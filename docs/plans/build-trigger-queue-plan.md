# 构建触发队列：多任务串行触发（间隔 1s）

> 状态：✅已执行（2026-10-14，`npm run build` 通过）
> 需求原文：调整构建触发逻辑——当有多个构建任务时，不要同时触发，要成队列形式，间隔一秒才触发下一个构建任务。
> 落点：`mywork/src/hooks/useBuildTasks.ts`（构建触发的唯一入口）+ 2 个展示文件；三个调用方与服务端零改动。

## 一、背景（现状事实）

- **唯一触发入口**：`src/hooks/useBuildTasks.ts` 的 `startBuildTask()`（模块级 store，与组件/页面可见性无关）。
  内部 `run()` 为 while 循环：`patchTask('building')` → `requestBuild()`（POST `/devops-api/deploy/build`）→
  成功 `done` 并启动制品轮询；命中 `BUILD_BUSY_DETAIL`（"上一任务尚未完成，请耐心等待"）且开启了自动重试时
  进入 `waiting`，按配置间隔重试（上限 `MAX_RETRY = 30`）。
- **三个调用点全部是"一次 map 出多个任务 + `Promise.all`"的并行模式**，N 个项目会在同一 tick 内并发 POST：
  1. `src/pages/RequirementListPage.tsx` `handleTrackBuild`（卡片单轨构建：该需求参与构建的全部项目，L188-190）
  2. `src/pages/RequirementListPage.tsx` `handleBatchBuild`（批量构建：去重后的多条构建目标，L361-363）
  3. `src/pages/QuickBuildPage.tsx` `handleBuild`（快速批量构建：汇总的全部项目，L233）
- **问题**：批量 10 个项目 = 10 个构建请求同时打到运维平台，并发提交易触发上游排队拒绝/不可预期行为。
- **服务端（mywork-server）**：钉钉 `/构建` 命令一次只提交 1 个 app，不存在批量并发场景 → **本次不改**。

## 二、目标行为

1. 多个构建任务的"提交构建请求"动作串行化：按调用顺序入队，相邻两次提交（发出 POST 的时刻）间隔 ≥ 1000ms。
2. 单个任务（或距上次提交已超过 1s）**无感知延迟**，立即触发。
3. 重试请求（busy 后重试）同样走队列 —— 全链路任意两次提交都间隔 ≥ 1s。
4. 排队中的任务在 UI 上可见（新增"排队中"状态），可被取消；取消后不再提交、不影响队列中其他任务。
5. 调用方零改动：`Promise.all` 等最终结果的语义不变（原本就要等所有任务终态），只是请求发出时刻被错开。

## 三、方案：模块级触发闸门（trigger gate）

在 `useBuildTasks.ts` 增加模块级"触发队列"（**只约束提交间隔，不等待前一个请求完成**）：

- `lastTriggerAt`：最近一次**提交时刻**（在真正发起请求前记录，不是响应后）；
- `triggerChain`：Promise 链尾，保证多个任务按 `startBuildTask` 调用顺序（FIFO）依次拿到触发时机；
- `acquireTriggerSlot(isCancelled)`：任务在每次 `requestBuild` 前调用——距上次提交不足 1s 则等待补齐；
  轮到时若任务已取消则放弃（不提交、不推进 `lastTriggerAt`，后续任务不受影响）。

### 关键取舍（为什么这么做）

- **只约束"提交间隔"，不等待前一个请求响应**：上游并发冲突（同一应用 busy）由既有 `BUILD_BUSY_DETAIL`
  重试机制兜底；若等待响应，批量构建总时长会被上游 RTT 拖长，也不符合"间隔一秒才触发下一个"的字面要求。
- **闸门放在 `startBuildTask` 内部，而非 3 个调用点**：避免三处重复实现、避免未来新增入口漏加队列
  （触发入口唯一，闸门天然全局生效）。
- **不采用"调用方 for + await delay"**：`startBuildTask` 返回的 Promise 是**任务终态**（含 busy 重试，可达分钟级），
  `await` 它会把间隔退化成"上一个任务完成后 1s"；且三处各写一遍易漂移。
- **不做"队列第 N 位"展示**：排队时长最多 (N−1) 秒，卡片显示"排队中"已足够，避免为瞬时信息扩大协议。

## 四、状态机（新增 queued 阶段）

```
         入队              获得触发时机              请求成功
 创建 ──→ queued ────────→ building ─────────────→ done（并启动制品轮询）
            │                  │   ↑                  │
            │ 取消             │   │ busy 重试         │
            ↓                  ↓   │                  ↓
        cancelled ←────────── waiting ─(间隔到)→ queued → building …
              （等待重试中取消）
```

- `queued`（新增）：已入队，等待触发时机（前序任务间隔 1s）。
- 取消路径：`queued` 与 `waiting` 共用 `controls.cancel` 通道（排队排队列、等重试等定时器，均为立即生效）；
  `acquireTriggerSlot` 内的 `isCancelled` 检查是**兜底**（防止已取消任务占用触发时间戳）；
  `building` 由循环内 `cancelled` 检查兜底（请求在途，见"行为边界"）—— 三者都收敛到 `cancelled` 终态。

## 五、涉及文件清单

| 文件 | 类型 | 改动摘要 |
|---|---|---|
| `src/hooks/useBuildTasks.ts` | 修改（主） | 新增 `queued` 阶段；新增模块级触发队列（`TRIGGER_INTERVAL_MS=1000` / `lastTriggerAt` / `triggerChain` / `acquireTriggerSlot`）；`run()` 每次 `requestBuild` 前排队；初始化 phase 与 `activeCount` 纳入 queued；导出 `isTaskActive()` 统一"进行中"判定 |
| `src/components/BuildPanel.tsx` | 修改 | `TASK_PHASE_TEXT` 增 `queued`（"排队中" / blue）；任务卡 `active` 判定改用 `isTaskActive`（排队中可取消） |
| `src/utils/buildLight.ts` | 修改 | `getBuildLight` 的 active 统计改用 `isTaskActive`（卡片小灯把排队中计入进行中） |
| `src/pages/RequirementListPage.tsx`、`src/pages/QuickBuildPage.tsx`、`src/build.ts`、`mywork-server/**` | **不动** | 调用方、协议层、服务端零改动 |

> ⚠️ `TASK_PHASE_TEXT` 是 `Record<BuildTaskPhase, { text; color }>` 穷举，新增阶段后**必须**同步补充，
> 否则 `tsc` 直接报错——这是编译期兜底，不是可选项。

## 六、分步实施

### 步骤 1：`useBuildTasks.ts` —— 类型与队列设施

**(1a) `BuildTaskPhase` 增加 `queued`**（放在最前，表示流水线起点）：

```ts
export type BuildTaskPhase =
  | 'queued' // 已入队，等待触发时机（多个任务间隔 1s 依次提交）
  | 'building' // 正在请求构建
  | 'waiting' // 命中「上一任务未完成」，等待下次重试
  | 'done' // 构建已触发成功
  | 'failed' // 失败（含非 busy 错误 / 达到重试上限 / 自动构建关闭）
  | 'cancelled'; // 用户主动取消
```

同时更新 `BuildTask.nextInSec` 注释的适用阶段（原写"非 waiting 为 null"，现在 queued/building 也为 null）：

```ts
  /** waiting 状态下距下次重试的秒数（用于展示），非 waiting 为 null */
  nextInSec: number | null;
```

**(1b) 新增"进行中"统一判定**（导出给 BuildPanel / buildLight 复用，避免三处各写 phase 列表）：

```ts
/** 任务是否处于进行中（排队中 / 构建中 / 等待重试）——计数、小灯、取消按钮共用 */
export function isTaskActive(task: BuildTask): boolean {
  return task.phase === 'queued' || task.phase === 'building' || task.phase === 'waiting';
}
```

**(1c) 新增模块级触发队列**（放在 `// --- module-level store ---` 区块附近，`MAX_RETRY` 常量之后）：

```ts
// --- 构建触发队列（批量/多任务串行提交，相邻两次间隔 1s，避免同时打到运维平台） ---
/** 相邻两次构建提交的最小间隔（毫秒） */
const TRIGGER_INTERVAL_MS = 1000;
/** 最近一次构建提交时刻（在真正发起请求前记录，非响应后） */
let lastTriggerAt = 0;
/** 触发排队链尾：保证多个任务按 startBuildTask 调用顺序（FIFO）依次获得触发时机 */
let triggerChain: Promise<void> = Promise.resolve();

/**
 * 排队获取一次构建触发时机：与上一次提交保持 >= TRIGGER_INTERVAL_MS 间隔。
 * - 只约束"提交间隔"，不等待前一个请求的响应（并发冲突由 busy 重试兜底）；
 * - 排队期间任务被取消 → 放弃本次触发（不提交、不推进 lastTriggerAt，后续任务不受影响）。
 * @param isCancelled 取消判定回调（排队中可能被用户取消）
 * @returns true = 可发起构建请求；false = 已取消，放弃触发
 */
function acquireTriggerSlot(isCancelled: () => boolean): Promise<boolean> {
  const slot = triggerChain.then(async () => {
    if (isCancelled()) return false;
    const waitMs = TRIGGER_INTERVAL_MS - (Date.now() - lastTriggerAt);
    if (waitMs > 0) {
      await new Promise<void>((resolve) => setTimeout(resolve, waitMs));
    }
    if (isCancelled()) return false;
    lastTriggerAt = Date.now();
    return true;
  });
  // 链尾只保留"排队完成"信号（吞掉布尔值），保证链条不中断
  triggerChain = slot.then(() => undefined);
  return slot;
}
```

### 步骤 2：`useBuildTasks.ts` —— `run()` 接入队列

`startBuildTask` 的 `run()` 循环内，在每次 `requestBuild()` 之前排队（首次提交与 busy 重试**统一**走队列）。
排队窗口期最长 (N−1) 秒，必须支持取消——**沿用现有 `controls` 取消通道**（`cancelBuildTask` 的取消失效问题由此解决）：

```ts
  const run = async (): Promise<BuildResult> => {
    let retry = 0;
    // eslint-disable-next-line no-constant-condition
    while (true) {
      if (cancelled) {
        return finish('cancelled', { detail: '已取消' }, { ok: false, detail: '已取消' });
      }
      // 入队等待触发时机：多个任务间隔 1s 依次提交（单任务/重试通常立即通过，无感知延迟）
      patchTask(id, { phase: 'queued', nextInSec: null });
      const gotSlot = await new Promise<boolean>((resolve) => {
        // 排队期间可取消：取消 → 标记 cancelled（acquireTriggerSlot 轮到时也会放弃，不占触发时间戳）+ 立即返回
        controls.set(id, {
          cancel: () => {
            cancelled = true;
            resolve(false);
          },
        });
        void acquireTriggerSlot(() => cancelled).then((ok) => {
          controls.delete(id);
          resolve(ok);
        });
      });
      if (!gotSlot) {
        return finish('cancelled', { detail: '已取消' }, { ok: false, detail: '已取消' });
      }
      patchTask(id, { phase: 'building', nextInSec: null });
      const r = await requestBuild({ app, env, update: false, buildOther });
      // ……以下原有逻辑（cancelled 检查 / r.ok → done + startArtifactPolling /
      //      401/403 失败 / 非 busy 失败 / 未开自动构建失败 / 超上限失败 / waiting 重试等待）全部不变
```

> 说明：
> - `waiting` 重试间隔到达后回到 `queued` → `building`，会先显示一瞬"排队中"再"构建中"；队列空闲时该状态一闪而过，无副作用。
> - 任务排队中被取消 → `run()` 经 `finish('cancelled')` 立即收尾（`controls` 随之清理）；它留在队列链里
>   的 slot 到检查点后返回 `false`（**不更新 `lastTriggerAt`**），因此排在其后的任务触发时刻不受影响。
> - `building`（请求在途）点取消仍为既有行为（不中断请求，按返回结果走）——不在本次范围，见"行为边界"。

### 步骤 3：`useBuildTasks.ts` —— 初始 phase 与计数

**(3a) 创建任务时初始状态改为 `queued`**（`run()` 立即执行，马上会按队列推进）：

```ts
  taskMap.set(id, {
    id,
    reqName,
    app,
    env,
    phase: 'queued', // 创建即入队（run() 随即排队获取触发时机）
    retry: 0,
    nextInSec: null,
    reqIds,
    updatedAt: Date.now(),
  });
```

**(3b) `activeCount` 改用 `isTaskActive`**（`useBuildTasks()` 返回值，排队中计入"进行中"）：

```ts
  const activeCount = tasks.filter(isTaskActive).length;
```

### 步骤 4：两个展示文件

**(4a) `src/components/BuildPanel.tsx`**

```ts
import { isTaskActive, useBuildTasks, type BuildTask, type BuildTaskPhase } from '../hooks/useBuildTasks';

const TASK_PHASE_TEXT: Record<BuildTaskPhase, { text: string; color: string }> = {
  queued: { text: '排队中', color: 'blue' },
  building: { text: '构建中', color: 'processing' },
  waiting: { text: '等待重试', color: 'warning' },
  done: { text: '已完成', color: 'success' },
  failed: { text: '失败', color: 'error' },
  cancelled: { text: '已取消', color: 'default' },
};
```

`BuildTaskItem` 内 `active` 判定改为：

```ts
  const active = isTaskActive(task);
```

（效果：排队中显示"取消"按钮而非"移除"，用户可取消尚未提交的任务。）

**(4b) `src/utils/buildLight.ts`**

```ts
import { isTaskActive, type BuildTask } from '../hooks/useBuildTasks';

// getBuildLight 循环内：
    if (isTaskActive(t)) light.active += 1;
    else if (t.phase === 'failed') light.failed += 1;
    else if (t.phase === 'done') light.succeeded += 1;
```

同步更新 `BuildLight.active` 注释：`/** 进行中（queued/building/waiting）任务数 */`。

### 步骤 5（无需改动，确认即可）

- `src/pages/RequirementListPage.tsx`、`src/pages/QuickBuildPage.tsx`：保留 `Promise.all` 与现有汇总提示，不改。
- `src/build.ts`：`requestBuild` 仍由 `startBuildTask` 独占调用（队列在其上游），不改。
- `mywork-server`：钉钉链路单次单 app，不改。

## 七、行为边界（验收口径）

| 场景 | 期望 |
|---|---|
| 单任务构建（卡片 1 个项目 / 快速构建 1 个项目） | 立即触发（`lastTriggerAt=0` 或间隔已 >1s），无延迟感 |
| 批量 N 个任务 | 第 i 个在 (i−1)×1s 后发出请求；网络面板可见 POST 依次间隔约 1s |
| 排队中取消 | **立即**变"已取消"（`controls.cancel` 直接 resolve）；该 app 不发请求；后续任务照常触发（不占用 1s 时间戳） |
| 请求在途（building）取消 | 既有行为：不中断已发出的请求，按返回结果走 —— 本次不改（排队窗口期已可取消，覆盖主要使用场景） |
| busy 重试 | 等待配置间隔后重新排队提交（在原有间隔之上最多再等 1s 排队） |
| 制品轮询 | 仅触发成功后启动，逻辑不变 |
| 多标签页 | 队列为模块级（每页面实例一份，与现有 taskMap 同隔离级别），不跨页共享 —— 与现状一致，不扩大范围 |

## 八、验收清单

1. `npm run build`（tsc + vite build）零错误。
2. 手测：快速构建页录入 5 个项目 → 批量构建 → DevTools Network 中 5 个 `POST /deploy/build` 依次间隔约 1s；
   右侧构建面板任务依次由"排队中"变"构建中"。
3. 单卡构建（1 个项目）无延迟感。
4. 取消一个"排队中"的任务 → 状态变"已取消"，Network 中无该 app 的构建请求。
5. 构造 busy 场景（同 app 连续/重复构建）→ 重试链路照常（waiting → queued → building）。
6. 卡片构建小灯：排队中的任务计入蓝色"进行中"灯态。

## 九、风险与回滚

- 影响面仅限前端 `useBuildTasks` 触发链路 + 2 处状态展示；协议、服务端、制品轮询均不涉及。
- 回滚：还原 `useBuildTasks.ts` / `BuildPanel.tsx` / `buildLight.ts` 三个文件即可（无数据迁移、无存储键变更）。
- 若未来上游允许全并发、需要恢复并行提交：将 `TRIGGER_INTERVAL_MS` 调为 0 或删除 `acquireTriggerSlot` 调用即可，
  队列设施与 `queued` 状态可保留。

## 十、后续可选（本次不做）

- 队列位置展示（"排队中 · 前序 2 个"）或提交进度提示；
- 间隔时长可配置（当前固定 1000ms，按需求硬编码）；
- 服务端（mywork-server）如新增钉钉批量构建命令，可按同一思路在其内部加串行闸门。

## 执行记录（2026-10-14）

- 按本计划落地 3 个文件：
  - `src/hooks/useBuildTasks.ts`：`queued` 阶段、触发队列（`TRIGGER_INTERVAL_MS` / `lastTriggerAt` / `triggerChain` / `acquireTriggerSlot`）、
    `isTaskActive()` 导出、`run()` 每次请求前排队（含排队期间可取消）、初始 phase 与 `activeCount` 纳入 queued；
  - `src/components/BuildPanel.tsx`：`TASK_PHASE_TEXT` 增 queued（"排队中" / blue）、`active` 判定改用 `isTaskActive`；
  - `src/utils/buildLight.ts`：`getBuildLight` 的 active 统计改用 `isTaskActive`。
- 验证：`npm run build`（tsc --noEmit + vite build）通过、零错误；三个改动文件 IDE 诊断零告警。
- 待人工手测（需登录运维平台）：快速构建页 5 个项目批量构建 → Network 面板确认 5 个 `POST /deploy/build`
  依次间隔约 1s；取消一个"排队中"任务确认不发请求；单卡构建无延迟感。
- 2026-10-14 调整：提交间隔由固定 1000ms 改为 **1000~2000ms 随机**——常量改为
  `TRIGGER_INTERVAL_MIN_MS` / `TRIGGER_INTERVAL_MAX_MS`（`useBuildTasks.ts`），每次排队在区间内随机取值；
  本文正文中「固定 1s / 1000ms」的描述以本条为准（行为边界表与验收清单按 1~2s 随机理解，已验证通过）。
- 未提交 git（按项目约定，提交需用户确认）。
