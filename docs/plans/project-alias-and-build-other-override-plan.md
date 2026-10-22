# 项目别名识别 + 按项目覆盖构建命令 执行计划

> 状态：✅ 已完成（2026-10-22）。`npm run build`（tsc --noEmit + vite build）通过。

## 概述

解决两个痛点：

1. **别名识别**：快速构建粘贴别名/俗称（如「客服系统」「新H5」）识别不到。现状 `parseProjectNames` 只做文本分割、`isUnknown` 只按 `app` 精确匹配，整条链路没有别名解析层，且 `DevopsApp` 只有一个官方 `alias`，无处登记多个别名。
2. **个别项目构建命令特殊**：`build_other` 只有「分支配置 buildOther」一层全局映射（`getBuildOther(env)`），无按项目覆盖入口。卡片构建 / 批量构建 / 快速构建三条链路共用此函数。

方案：`DevopsApp` 增加 `aliases`（用户私有多别名，同步不覆盖）与 `buildOtherOverrides`（按环境覆盖构建命令）两个字段；新增统一别名解析函数；`getBuildOther` 带项目参数按「项目覆盖 → 分支配置 → 环境本身」优先级收口；项目配置页提供两个字段的编辑入口。

## 涉及文件清单

### 修改

| 文件 | 改动 |
| --- | --- |
| `src/config/devopsApps.ts` | `DevopsApp` 增加 `aliases?: string[]`、`buildOtherOverrides?: Record<string, string>`；新增 `resolveProjectApp()` 与 `resolveBuildOther()` 两个纯函数 |
| `src/pages/QuickBuildPage.tsx` | 录入时别名翻译为真实 app 名；未识别警示；手动添加下拉搜索纳入别名；`buildOtherOf` 带项目参数；复制清单格式确认 |
| `src/hooks/useWorkTracker.ts` | `useBuildPlan.getBuildOther(project, env)` 签名加项目参数，内部走 `resolveBuildOther`；`mergeSynced` 确认不覆盖 `aliases`/`buildOtherOverrides` |
| `src/batch.ts` | `BuildPlanLike.getBuildOther` 签名同步；`collectBuildTargets` 中 buildOther 计算移入项目循环 |
| `src/pages/RequirementListPage.tsx` | 两处 `getBuildOther(env)` 调用点改为按项目取值 |
| `src/pages/ProjectConfigPage.tsx` | 「别名」列改可编辑；新增「更多别名」tags 列；新增「构建命令覆盖」编辑弹窗；搜索过滤纳入 aliases |

### 新增

无新文件（解析函数就近放 `config/devopsApps.ts`，与数据同处）。

## 分步实施细节

### 第 1 步：数据模型与纯函数（`src/config/devopsApps.ts`）

`DevopsApp` 接口追加：

```ts
export interface DevopsApp {
  // ...既有字段不变
  /**
   * 用户私有别名列表（俗称/缩写/历史名，如 customerservice 配 ['客服','客服系统']）。
   * 与运维平台同步的官方 alias 分离——mergeSynced 只刷新 alias/group，绝不覆盖本字段。
   * 快速构建录入、手动添加搜索、项目配置页搜索均纳入匹配。
   */
  aliases?: string[];
  /**
   * 按环境覆盖构建命令（运维平台 build_other 字段）。
   * key = 分支配置的环境标识（BranchConfig.value，如 'pre-txnj'），value = 该项目在该环境的构建命令。
   * 优先级高于分支配置 buildOther；未配置的环境走分支配置/环境本身。
   */
  buildOtherOverrides?: Record<string, string>;
}
```

新增两个纯函数（JSDoc 齐全）：

```ts
/** 别名解析命中来源 */
export type AppMatchBy = 'app' | 'alias' | 'aliases';

/**
 * 把用户输入（项目名/官方别名/私有别名）解析为真实 app 名。
 * 匹配顺序：app 精确（忽略大小写）→ alias 精确 → aliases 精确（均忽略大小写、首尾空白）。
 * 不做模糊/包含匹配，避免误伤（如 'live' 命中一堆 live* 项目）。
 * @returns 命中返回 { app, matchedBy }，未命中返回 { app: null }
 */
export function resolveProjectApp(
  input: string,
  apps: DevopsApp[],
): { app: string | null; matchedBy?: AppMatchBy }

/**
 * 取某项目某环境的构建命令（运维平台 build_other 字段）。
 * 优先级：项目 buildOtherOverrides[env]（非空）→ 分支配置 buildOther（非空）→ env 本身。
 * 三条构建链路（卡片/批量/快速）统一走此函数，禁止各自实现。
 */
export function resolveBuildOther(
  app: string,
  env: string,
  branches: BranchConfig[],   // 从 config/branches import 类型
  apps: DevopsApp[],
): string
```

注意 `config/devopsApps.ts` import `BranchConfig` 类型——检查是否产生循环依赖：`config/branches.ts` 只 import `BuildEnv`（来自 `build.ts`），`build.ts` import `devopsApps.ts`。**`devopsApps.ts` 只 `import type { BranchConfig }`，不产生运行时循环**，安全。

### 第 2 步：快速构建页别名翻译（`src/pages/QuickBuildPage.tsx`）

1. `handleAdd`：`parseProjectNames(input)` 之后逐项 `resolveProjectApp`：
   - 命中 → 存真实 app 名；收集 `原文→app` 映射，message 提示（如「已录入 5 项，其中 2 项按别名识别：客服→customerservice」）。
   - 未命中 → 保留原文（维持现状可强行构建），统计数量并入提示。
   - 批次去重按翻译后的 app 名。
2. 批次 `projects` 存翻译后的真实 app 名；汇总、复制、构建链路无需再改（已是真名）。
3. 手动添加 Select：
   - `options.label` 保持 `app（alias）`；
   - 增加自定义 `filterOption`：匹配 `app` / `alias` / `aliases` 任一包含输入（忽略大小写），把 `aliases` 拼进 option 的某个字段供过滤（如 `option.keywords = [app, alias, ...aliases].join(' ')`）。
4. `buildOtherOf(env)` 改为 `buildOtherOf(project, env)`，内部调 `resolveBuildOther(project, env, branches, apps)`；`handleBuild` 中按项目调用。
5. 复制清单 `handleCopy`：`项目名【…】` 中的 `…` 改为该项实际的 `buildOtherOf(p, env)`（复制出去给别人照做的清单必须是真实构建命令，否则特殊命令项目会被做错）。在文档与 PR 说明中注明此行为变化。

### 第 3 步：构建命令按项目覆盖（`useWorkTracker.ts` / `batch.ts` / `RequirementListPage.tsx`）

1. `useBuildPlan`：
   - 内部增加 `const { apps } = useDevopsApps();`
   - `getBuildOther(project: string, env: BuildEnv): string` → `return resolveBuildOther(project, env, branches, apps);`
   - JSDoc 更新优先级说明。
2. `batch.ts`：
   - `BuildPlanLike.getBuildOther` 签名改 `(project: string, env: BuildEnv) => string`，注释同步。
   - `collectBuildTargets`：当前在 track 循环内先算 `const buildOther = buildPlan.getBuildOther(env)` 再进项目循环——**把该行移入项目 `for` 循环内**，改为 `buildPlan.getBuildOther(it.project, env)`。去重 key `${project}::${buildOther}` 不变（天然兼容按项目覆盖）。
3. `RequirementListPage.tsx` 两处：
   - 卡片构建（约 187 行）：`buildPlan.getBuildOther(env)` 提升到 `items.map` 内按 `it.project` 取值，即 `startBuildTask(req.name, it.project, env, buildPlan.getBuildOther(it.project, env), [req.id])`。
   - 批量构建（约 362 行）：`collectBuildTargets` 已算好 `b.buildOther`，无需改动。

### 第 4 步：项目配置页编辑入口（`src/pages/ProjectConfigPage.tsx`）

1. **「别名」列**（官方 alias）：改为行内编辑（复用 `GitUrlInput` 模式抽成通用 `InlineTextInput`，或就地支一个小组件），失焦/回车 `update(record.app, { alias: v })`。
2. **「更多别名」列**（aliases）：`Select mode="tags" size="small"`，值 `record.aliases ?? []`，`onChange={(vals) => update(record.app, { aliases: vals.map(v=>v.trim()).filter(Boolean) })}`；宽度约 220，placeholder「回车添加，如：客服」。
3. **「构建命令覆盖」列**：
   - 单元格展示：无覆盖显示 `—`；有覆盖显示若干个 `Tag`：`pre-txnj→xxx`。
   - 点击「编辑」打开 Modal：动态行列表，每行 = 环境下拉（`useBranches().branches` 的 value/label，不允许重复选已用环境）+ 命令 Input；行尾删除按钮；底部「+ 添加一行」。确定时组装 `Record<env, cmd>`（剔除空 cmd、空 env、重复 env 后非空才写入，否则置 `undefined`），`update(record.app, { buildOtherOverrides: obj })`。
4. 顶部搜索 `filteredApps`：过滤条件追加 `aliases` 任一包含关键字。
5. 「新增项目」Modal 追加 `aliases`（tags 输入）字段；`buildOtherOverrides` 不在新增弹窗（新增后再编辑即可）。

### 第 5 步：同步合并保护确认（`useWorkTracker.ts` `mergeSynced`）

现状 `mergeSynced`：`{ ...local, alias: r.alias, group: r.group }` —— 展开 local 后仅覆盖 alias/group，`aliases`/`buildOtherOverrides` 天然保留，**无需改代码**，但要加一条注释申明「用户私有字段（aliases/buildOtherOverrides/gitUrl）不在同步覆盖范围」。

### 第 6 步：验证

1. `npm run build`（含 `tsc --noEmit`）零错误。
2. 手工自验清单：
   - 快速构建粘贴 `客服系统、customerservice、不存在xyz` → 前两项录入为 `customerservice`（去重后 1 项），第三项保留原文带警告图标。
   - 给某项目配 `buildOtherOverrides: { 'pre-txnj': 'special-cmd' }` → 快速构建选 pre-txnj 触发，确认请求 payload `build_other: 'special-cmd'`（DevTools Network）；其他环境不受影响。
   - 卡片构建/批量构建同项目同环境验证 payload。
   - 项目配置页点「一键同步」→ 已配置的 aliases/覆盖/gitUrl 不丢。
   - 复制清单中特殊项目显示覆盖后的命令。

## 关键依赖与上下文

- 存储向后兼容：两字段均为 optional，`work-tracker:devops-apps:v1` key 不变，旧数据无需迁移。
- `resolveBuildBranch`（`build.ts`）中 live-h5-2 的分支特殊解析**不在本期范围**（那是 branch 字段而非 build_other），保持现状。
- 改动纪律提醒（`batch.ts` 文件头）：`getBuildItems`/`getMrItems` 范围函数不动；本次只动 buildOther 取值，不触碰项目范围。
- 录入提示文案保持简短，避免 message 刷屏：别名命中明细合并成一条。

## 验收标准

- [x] 别名（官方 alias + 私有 aliases）录入快速构建可正确翻译为真实项目名
- [x] 未识别项保留原文并有警示，不阻断
- [x] 按项目+环境的 build_other 覆盖对三条构建链路全部生效
- [x] 项目配置页可编辑 alias / aliases / 构建命令覆盖，且同步不丢用户私有配置
- [x] `npm run build` 通过
