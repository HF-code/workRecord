# work-tracker MCP 接入规划

> 目标：把 work-tracker 已有的能力（需求台账、双轨状态、构建、制品、MR 链接）封装成 MCP Server，
> 让 CodeBuddy 这类 Agent 用一句话就能查台账、推阶段、发起构建、盯制品，而不需要人肉翻页面。
>
> **本文是规划文档，不含实现**。落地时按第九章阶段推进，每阶段独立可验收。

---

## 一、结论先行

| 判断 | 内容 |
|---|---|
| 值不值得做 | **值得，但只在"口径固化 + 动作封装"这一层做**。让 AI 读 JSON 文件也能答对 60%，但双轨派生规则、构建/MR 口径差异、「不参与构建」这类业务规则 AI 猜不出来，必须由代码给出唯一答案 |
| 首版形态 | 本地 **stdio MCP Server**，独立进程，直读服务端云端数据文件 + 复用服务的 devops 客户端；**不做 HTTP 服务、不改前端** |
| 首版能力 | **只读**：需求查询、发版日历、项目/分支配置、制品查询、MR/构建链接生成、身份与数据健康检查 |
| 写能力 | 阶段 2 才开，且必须先解决「云端整份覆盖」的冲突问题（见第七章），否则 MCP 写的需求会被浏览器下一次编辑静默冲掉 |
| 代码归属 | 落在 **`mywork-server/src/mcp/`**，复用 `devopsClient` / `accounts` / `config` / `requirementsStore`；领域纯函数通过打包 alias 复用 `mywork/src/config/track.ts`、`batch.ts`、`config/devopsApps.ts` |
| 关键红线 | ① 不复制双轨规则，只 import；② 不自动创建 MR，只生成预填链接（沿用项目约定）；③ 不碰浏览器 localStorage；④ 不回传 cookie / COOKIE_KEY |

---

## 二、能力盘点：现有资产 → MCP 映射

| # | 现有能力 | 代码位置 | MCP 可用性 | 说明 |
|---|---|---|---|---|
| 1 | 需求台账（增删改查） | `mywork/src/storage.ts` + `hooks/useWorkTracker.ts` | ⚠️ 数据在 localStorage | 需换数据源：读云端文件 `mywork-server/data/requirements/<email>.json` |
| 2 | 双轨领域模型（阶段/派生状态/上线判定） | `mywork/src/config/track.ts` | ✅ 纯函数，零 DOM | **直接复用，禁止重写** |
| 3 | 批量口径（构建 vs MR 范围差异、去重、排除） | `mywork/src/batch.ts` | ✅ 纯函数（间接 import `build.ts`，顶层无 DOM 副作用） | 直接复用 |
| 4 | 项目配置（别名、gitUrl、buildOther 覆盖、不参与构建） | `mywork/src/config/devopsApps.ts` | ✅ 纯数据 + 纯函数 | 默认值可用；用户私有配置需读配置导出包 |
| 5 | 分支配置 | `mywork/src/config/branches.ts` | ✅ 纯数据 | 同上 |
| 6 | 构建提交（含 live-h5-2 分支解析） | `mywork-server/src/devopsClient.ts` `submitBuild` | ✅ cookie 作入参，服务端原生 | 直接复用 |
| 7 | 制品查询 | 同上 `queryArtifact` | ✅ | 需 email（= 账号） |
| 8 | 构建记录页链接 | `mywork-server/src/devopsClient.ts` `buildRecordUrl`（未导出） | ⚠️ 私有函数 | 导出或在 MCP 内按同一规则拼装 |
| 9 | 身份（devops cookie → email） | `mywork-server/src/devopsUser.ts` `getEmailByCookie` | ✅ | 顺带做 cookie 有效性探测 |
| 10 | 账号与加密 cookie | `mywork-server/src/accounts.ts` | ✅ 需 `COOKIE_KEY` | 复用即免登录，无需浏览器 |
| 11 | 云端需求读写（原子写） | `mywork-server/src/requirementsStore.ts` | ✅ | MCP 写操作也走它，保证格式与 updatedAt 一致 |
| 12 | 钉钉推送 | `mywork-server/src/dingtalk.ts` `pushBuildResult` | ⚠️ 强耦合构建任务 | 阶段 3 再评估，避免与现有 MCP 的钉钉能力重复 |
| 13 | 构建任务内存态（队列/轮询） | `mywork/src/hooks/useBuildTasks.ts` | ❌ 浏览器内存 | MCP 不做长轮询，改「单次查制品 + 上层按需重试」 |

**由此确定的数据源优先级**（`RequirementStore` 抽象）：

| 优先级 | 来源 | 读写 | 场景 |
|---|---|---|---|
| 1 | `data/requirements/<account>.json`（云端副本） | 读 + 写（阶段 2） | 默认 |
| 2 | `WORK_TRACKER_REQUIREMENTS_FILE` 指定的导出包（`work-tracker-all-*.json`，version 2） | 只读 | 服务没跑 / 无 cookie 时的离线兜底 |
| 3 | 浏览器 localStorage | 不接入 | 阶段 3 可选（CDP 连调试端口），默认放弃 |

---

## 三、架构设计

### 3.1 部署形态

```mermaid
flowchart LR
    CB["CodeBuddy"] -->|"stdio / JSON-RPC"| MCP["work-tracker MCP<br/>node dist/mcp/bin.js"]
    MCP --> RT["ReqStore<br/>云端 JSON / 导出包"]
    MCP --> DOM["领域层（复用前端纯函数）<br/>track.ts · batch.ts · devopsApps.ts"]
    MCP --> SRV["服务端模块（同包复用）<br/>devopsClient · accounts · devopsUser"]
    SRV -->|"cookie 透传"| DEV["devops.vzan.com<br/>/deploy/build · /system/user"]
    MCP -.->|"阶段 3 可选 HTTP transport"| KOA["mywork-server /mcp"]
```

**为什么用 stdio 而不是挂 Koa**：
- CodeBuddy 本地起进程即用，不依赖 server 常驻、不占端口、不需要处理 CORS 与鉴权；
- 需要的数据（云端 JSON 文件、`accounts.json`、`buildJobs.json`）都在同机同目录，进程内直读比走 HTTP 少一层故障面；
- 阶段 3 若要远程接入，MCP SDK 支持同一套 handler 换 `StreamableHTTPServerTransport`，代码零重写。

**为什么不做长轮询**：MCP 是「请求-响应」模型，工具里阻塞 20 分钟等制品会拖死整个会话。改为 `check_build` 单次快照 + 返回 `nextPollAfterSeconds: 30`，由 Agent 自行决定再查。

### 3.2 模块划分

```
mywork-server/
├─ src/
│  ├─ (现有) index.ts / devopsClient.ts / devopsUser.ts / accounts.ts / requirementsStore.ts / config.ts
│  └─ mcp/
│     ├─ bin.ts            # 进程入口：加载配置 → 注册工具 → StdioServerTransport
│     ├─ server.ts         # McpServer 实例 + 工具注册（按阶段分组开关）
│     ├─ context.ts        # 一次调用的运行上下文：account、cookie、apps、branches、store
│     ├─ identity.ts       # 账号解析（env → accounts.json 唯一账号 → 报错）、cookie 有效性
│     ├─ store/
│     │  ├─ types.ts       # RequirementStore 接口
│     │  ├─ cloudFile.ts   # 读 data/requirements/<account>.json
│     │  └─ exportFile.ts  # 读导出包 v2
│     ├─ config.ts         # 项目/分支配置加载：DEFAULT_* + 可选 settings 导出包覆盖
│     ├─ domain.ts         # 单一出口，re-export mywork 的 track/batch/devopsApps 纯函数
│     ├─ view/
│     │  ├─ list.ts        # 精简列表 + 筛选（关键词/项目/轨/环境/整体状态/日期）
│     │  ├─ detail.ts      # 单条详情 + 每轨「下一步动作」+ 链接
│     │  ├─ calendar.ts    # 发版日历 + 风险标记
│     │  └─ hints.ts       # 下一步建议 / 风险标记（纯函数，重点测试对象）
│     ├─ actions/
│     │  ├─ build.ts       # payload 组装（前端口径）+ submitBuild + 结果映射
│     │  ├─ artifact.ts    # 制品查询 + branch 解析 + 记录页链接
│     │  └─ write.ts       # 阶段 2：save/updateTrack/delete + 乐观锁
│     └─ shared/
│        ├─ errors.ts      # McpError 语义化错误（缺身份/无 cookie/数据为空/参数非法）
│        └─ format.ts      # markdown 表格渲染 + 统一 freshness 尾注 + 体积裁剪
├─ tsconfig.mcp.json       # MCP 专用类型检查（rootDir 不设，允许跨目录引入 mywork/src）
├─ tsup.mcp.config.ts      # 打包成单文件 dist/mcp/bin.js（alias 解析跨包 import）
└─ package.json            # 新增 scripts.build:mcp / scripts.mcp / devDependency: tsup、@modelcontextprotocol/sdk
```

**跨包复用的落地方式（关键）**：`mywork-server` 的 `tsconfig.json` 是 `rootDir: "src"`，直接 import `../../mywork/src/...` 会让 `tsc` 报「不在 rootDir 下」。因此：

- `tsc`（现有 `npm run build`）**不参与** MCP 编译，现有构建链路完全不受影响；
- MCP 用 `tsup` 打包：`tsup src/mcp/bin.ts --format esm --platform node --bundle --out-dir dist/mcp`，alias 表：
  - `@domain/*` → `../mywork/src/*`
  - `@app/*` → `./src/*`
- 打包产物是单文件 + 依赖外置（`noExternal: []`，SDK 走 node_modules），运行时**不依赖**跨目录相对路径，也就绕开了 ESM 扩展名与 rootDir 限制；
- 类型检查单独跑 `tsc -p tsconfig.mcp.json --noEmit`（设 `rootDir: "."`、`include: ["src/mcp", "../mywork/src"]`），进 CI 或提交前手动跑。

> 备选（不推荐）：把 `track.ts`/`batch.ts`/`devopsApps.ts` 抽成 `packages/shared-domain`。收益是彻底解耦，代价是要改前端 20+ 处 import 且需同步 mywork-server 与 CI，属于「为了 MCP 重构主工程」，性价比低。**除非第三阶段要给 App/小程序复用，再考虑抽包。**

### 3.3 一次调用的执行链

```
工具 handler
  → buildContext()        // 解析 account + cookie + 数据源 + 配置（带进程内缓存，TTL 60s）
  → store.read()          // 读需求数组（附带 updatedAt / source / count）
  → domain.*              // 复用 track/batch 算派生状态与范围
  → view.* / actions.*    // 组装 markdown 或执行动作
  → format.withFreshness() // 统一在尾部附「数据源 / 更新时间 / 条数 / 提示」
```

`buildContext` 只做三件事，且都在进程启动后首次调用时惰性执行，避免每次工具调用都读盘：
1. 账号：`WORK_TRACKER_ACCOUNT` → 否则 `accounts.json` 只有一个账号则用它 → 否则报错并列出可选账号；
2. cookie：`accounts.json` 解密（需 `COOKIE_KEY`）→ 否则 `WORK_TRACKER_COOKIE` 环境变量 → 都没有则「只读台账可用、构建/制品不可用」降级；
3. 配置：`WORK_TRACKER_SETTINGS_FILE`（「系统配置 → 导出配置」的文件，`SETTINGS_BUNDLE_VERSION = 1`）→ 没有则 `DEFAULT_DEVOPS_APPS` / `DEFAULT_BRANCHES`。

**降级原则**：任何一项缺失都不能让整个 Server 起不来。工具按需报错，且错误文案直接告诉用户「缺什么、怎么补」。

---

## 四、工具清单

命名不带业务前缀（CodeBuddy 侧会显示 server 名 `work-tracker`）。共 12 个，阶段 1 只暴露前 8 个只读工具。

### 4.1 只读工具（阶段 1，默认可写开关关闭也全开）

#### 1) `list_requirements`

| 项 | 内容 |
|---|---|
| 用途 | 按条件筛需求，返回精简表。回答「这周要上线哪些」「哪些卡在 test」 |
| 入参 | `keyword?`（匹配名称/TAPD/备注/项目名/项目别名）、`project?`、`track?`（`weizan`/`star`）、`env?`、`overallStatus?`、`releaseDateFrom?`/`releaseDateTo?`（YYYY-MM-DD）、`onlyPending?`（排除已发布）、`limit?`（默认 30，上限 100）、`format?`（`markdown` 默认 / `json`） |
| 出参 | 表格：名称、整体状态、微赞轨、星享轨、发版日、项目数；尾注 freshness；`total` 与 `returned` 分列 |
| 备注 | 排序：发版日升序（空日期置后）→ 更新时间降序。超限时明确提示「共 N 条，已返回 M 条，请加筛选条件」 |

#### 2) `get_requirement`

| 项 | 内容 |
|---|---|
| 用途 | 单条详情 + 可执行的下一步 + 全部链接 |
| 入参 | `id?` 或 `name?`（模糊，命中多条时返回候选列表而非随便选一条） |
| 出参 | 基本信息、两轨状态（阶段/测试通过/是否在线）、项目清单（含 `gitUrl`、`excludeFromBuild`、`buildOther` 解析结果）、每轨 `nextActions[]`（如「生成到 pre 的 MR」「等待测试确认」「移除星享轨」）、`links`（每项目每轨的 MR 预填地址、构建记录页） |
| 备注 | `gitUrl` 缺失时该项目的 MR 链接显示「未配置仓库地址」，不静默省略 |

#### 3) `release_calendar`

| 项 | 内容 |
|---|---|
| 用途 | 发版视角的聚合视图，日会/周报直接用 |
| 入参 | `days?`（默认 14，范围 1~90）、`from?`（默认今天）、`track?`、`includeReleased?`（默认 false） |
| 出参 | 按发版日分组；每组列出需求、整体状态、两轨阶段；附 `risks[]` |
| 风险规则（纯函数 `hints.riskFlags(req, today)`） | ① 发版日 ≤3 天且任一已开始轨未到 `pre`/`prod-txnj` → 「临近发版未到预发」；② 轨已到 `pre` 但 `testPass` 未勾 → 「预发未验收」；③ 需求无项目 → 「未配置项目」；④ 发版日已过且未发布 → 「逾期未上线」 |

#### 4) `list_projects`

| 项 | 内容 |
|---|---|
| 入参 | `keyword?`（匹配 app/alias/aliases）、`group?`、`excludeFromBuild?`、`limit?` |
| 出参 | app、alias、私有别名、分组、gitUrl、是否参与构建、按环境覆盖的 buildOther |
| 备注 | 这是 AI 生成构建参数前的必查项；同时提示 `configSource`（defaults / settings 文件） |

#### 5) `list_branches`

| 项 | 内容 |
|---|---|
| 出参 | 分支标识、展示名、是否默认、`buildOther`（空则回退标识本身）；附两轨环境链 `TRACK_ENVS` |

#### 6) `check_build`

| 项 | 内容 |
|---|---|
| 用途 | 查制品：好了没、失败没、下载地址 |
| 入参 | 二选一：① `requirementId` + `track?`（该轨当前环境，展开为全部参与构建的项目）；② `app` + `env` |
| 出参 | 每项：`app`、`env`、`branch`（`origin/xxx`，live-h5-2 走特判）、状态（成功/失败/进行中/无记录）、`fileUrl`、构建记录页链接 |
| 备注 | `queryArtifact` 需要 email → 用当前账号；无 cookie 时报「构建查询需要 devops 身份」，并给出补 cookie 的两条路径；返回 `nextPollAfterSeconds: 30` 提示上层再来一次 |

#### 7) `generate_mr_links`

| 项 | 内容 |
|---|---|
| 用途 | 批量生成 MR 预填链接（**只生成链接，不创建 MR**） |
| 入参 | `requirementIds[]`（或 `all?` + 筛选条件）、`track?`、`targetEnv?`（默认取轨当前环境） |
| 出参 | 按「需求 × 项目」展开的链接清单，去重同项目同目标分支；`skipped[]` 记录缺 gitUrl 的项目 |
| 备注 | 复用 `batch.getMrItems`（**不受 `excludeFromBuild` 影响**，与页面口径一致），禁止用 `getBuildItems` |

#### 8) `system_status`

| 项 | 内容 |
|---|---|
| 用途 | 排障第一现场：身份、数据、配置、写开关 |
| 入参 | `probe?`（默认 false；为 true 时额外用一次 `/deploy/application` 探活上游） |
| 出参 | server 版本、账号、cookie 是否有效（调用 `getEmailByCookie` 验证）、数据源与路径、`updatedAt`、条数、配置来源与项目/分支数、写能力开关、缺失项与修复建议 |
| 红线 | 永不返回 cookie 原文、COOKIE_KEY、任何密钥；只返回布尔与脱敏账号 |

### 4.2 动作工具（阶段 2，需 `WORK_TRACKER_MCP_ALLOW_WRITE=1` + 每次调用 `confirm: true`）

#### 9) `trigger_build`

| 项 | 内容 |
|---|---|
| 入参 | `requirementId` + `track` 或 `targets[]`（`app`/`env`/`buildOther?`）、`dryRun`（**默认 true**）、`confirm` |
| 行为 | `dryRun:true` 只返回将要提交的 payload 预览（app / branch / build_other / env / update）；`dryRun:false` 且 `confirm:true` 才真正提交 |
| 限制 | 单次最多 5 个 target（超出要求分批）；串行提交、间隔 1s（对齐前端队列语义）；「上一任务尚未完成」原样返回并建议稍后重试，**MCP 内不做 30 次重试** |
| 口径 | `buildOther` 用 `resolveBuildOther(app, env, branches, apps)`（前端口径：项目覆盖 → 分支配置 → env）。**不要直接调 `requestBuildAs`**——它把 `buildOther` 写死为 `env`，已落后于前端 |
| 返回 | 逐项结果 + 构建编号 + 构建记录页链接；失败项给原始文案 |

#### 10) `save_requirement`

| 项 | 内容 |
|---|---|
| 入参 | `id?`（有则编辑）、`name`、`tapdUrl`、`releaseDate`、`version`、`items[]`（`project`/`branch`）、`remark?`、`confirm` |
| 行为 | 走 `requirementsStore.writeRequirementDoc` 原子写；新建时生成 id/createdAt/updatedAt，两轨默认 `null`；编辑时保留未传字段与两轨状态 |
| 校验 | `items` 中项目名必须在配置里存在，否则报错并给出最接近的候选（防止手抖写出脏项目名） |

#### 11) `update_track`

| 项 | 内容 |
|---|---|
| 入参 | `requirementId`、`track`、`action`（`setEnv` / `next` / `toggleTestPass` / `remove`）、`env?`、`confirm` |
| 语义 | `setEnv` 设置环境并**重置该轨 testPass**（与页面一致）；`next` 按 `TRACK_ENVS` 前进一格（末段不再前进）；`remove` 置 `undefined`（该轨移除，不是 `null`） |
| 红线 | 严格区分 `undefined`（移除）与 `null`（未开始），禁止用 `!env` 一把抓 |

#### 12) `delete_requirement`

| 项 | 内容 |
|---|---|
| 入参 | `id`、`confirmName`（必须与需求名完全一致）、`confirm` |
| 行为 | 仅从云端文件删除；返回「本地浏览器仍可能有该条，需在页面点『从云端获取数据』才会消失」 |

---

## 五、Resources 与 Prompts

### 5.1 Resources（让模型按需拉，不占工具列表）

| URI | 内容 | MIME |
|---|---|---|
| `work-tracker://requirements` | 当前账号全量需求（**精简版**：去掉 `remark` 长文本与重复字段） | `application/json` |
| `work-tracker://requirements/{id}` | 单条完整 | `application/json` |
| `work-tracker://config/projects` | 项目配置 | `application/json` |
| `work-tracker://config/branches` | 分支配置 | `application/json` |
| `work-tracker://guide/release-model` | 双轨模型说明 + 术语表（摘自 `架构导读.md` 第三、八章） | `text/markdown` |

`guide/release-model` 的价值：让 Agent 说人话（「微赞轨到 pre 了」而不是「envWeizan=pre」），也防止它自己发明状态语义。

### 5.2 Prompts

| 名称 | 参数 | 作用 |
|---|---|---|
| `release-brief` | `from?`、`days?` | 发版简报：分组清单 + 风险项 + 建议动作 |
| `stuck-requirements` | `env?`、`idleDays?`（默认 3） | 找出停在某环境过久的需求（用 `updatedAt` 判空闲），给下一步 |
| `build-and-watch` | `requirementId`、`track` | 引导式流程：dryRun 预览 → 确认 → 提交 → 按 `nextPollAfterSeconds` 复查 |

> Prompt 只做「把工具串起来的模板」，不放业务规则——规则一律在 `domain.ts` / `hints.ts` 里。

---

## 六、参数与返回约定

### 6.1 返回格式

统一返回 `content: [{ type: 'text', text }]`，默认 markdown（人读 + 模型读都友好），`format: 'json'` 时返回紧凑 JSON。同时在 `structuredContent` 放一份机器可读结构（CodeBuddy 支持则用，不支持也不影响）。

**体积控制**（这是 MCP 最容易被忽略的坑）：

- `list_*` 类工具默认 `limit: 30`，硬上限 100，超限必须截断并明确告知；
- 表格里不放大段 `remark`、不重复项目明细；
- 全量数据走 Resource，不走工具返回。

### 6.2 统一 freshness 尾注

每个读工具末尾固定输出一行，让模型知道数据新旧，避免拿三天前的快照当实时：

```
> 数据源：cloud /data/requirements/xxx@vzan.com.json · 更新于 2026-11-25 10:12 · 共 37 条 · 配置：settings.json
```

当「云端 0 条但导出包有数据」或「updatedAt 距今 > 7 天」时追加 ⚠️ 提示与修复建议。

### 6.3 错误语义

| 场景 | 返回 |
|---|---|
| 缺账号 / 多账号未指定 | `isError: true` + 文案列出可选账号 + 设置 `WORK_TRACKER_ACCOUNT` 的方法 |
| 无 cookie（构建类工具） | 文案给两条路径：① 在网页「外接钉钉 → 保存」写入 accounts.json；② 设 `WORK_TRACKER_COOKIE` |
| cookie 失效 | 明确「身份校验失败」+ 建议刷新 cookie |
| 数据为空 | 不报错，返回空表 + 提示「若浏览器有数据，请在页面点『上传到云端』」 |
| 参数非法 | 指出字段与期望格式（如 `env` 不在两轨链路内时列出合法值） |

---

## 七、核心风险：云端整份覆盖导致「写了就丢」

**这是整个方案唯一必须提前解决的问题。**

现状：`PUT /api/requirements` 是整份覆盖；前端 `useWorkTracker` 每次改动都整份上传，且没有基于 `updatedAt` 的冲突检测。因此如果 MCP 直接写云端文件：

1. 用户在 MCP 里新增一条需求 → 云端文件更新；
2. 用户回到网页，页面内存里还是旧列表（打开页面时读的 localStorage）；
3. 用户随手改个备注 → 前端整份上传 → **MCP 新增的那条被静默抹掉**。

### 对策（按投入排序）

| 方案 | 做法 | 评价 |
|---|---|---|
| A. 首版不写（推荐先做） | 阶段 1 只读；写需求仍在页面做。MCP 输出「建议操作清单」 | 零风险、零改动，先验证 Agent 用起来是否顺手 |
| B. 写 + 强提示 | 写成功后工具文案强制要求「立刻在页面点『从云端获取数据』」；同时写入 `updatedAt` 供 `system_status` 展示 | 成本低、仍需人配合，容易忘 |
| C. 乐观锁（阶段 2 必做） | 写前读云端 `updatedAt`，与本次会话上次读到的值比对，不一致则拒绝并返回差异摘要；前端 PUT 也加 `ifUnmodifiedSince` 校验 | 中等成本，能防「覆盖别人的改动」，但防不住「用户页面内存旧」 |
| D. 数据源上移（根治） | 服务端成为唯一事实源：前端启动先拉云端、写入后回写；localStorage 降级为离线缓存；`updatedAt` 做乐观并发 | 改动大（`useWorkTracker` + 冲突 UI + 离线策略），但这是 MCP 写能力真正可靠的前提，也是以后多端协作的前提 |

**规划结论**：阶段 1 走 A；阶段 2 走 C + B；D 作为独立改造项另行评估（与「钉钉阶段二上 DB」是同一个方向，可以合并立项）。

---

## 八、安全与权限

| 措施 | 说明 |
|---|---|
| 写能力默认关闭 | `WORK_TRACKER_MCP_ALLOW_WRITE` 未设或不为 `1` 时，动作类工具**不注册**（不是返回错误，避免模型反复尝试） |
| 双重确认 | 每个写工具必须 `confirm: true`；`delete_requirement` 额外要求 `confirmName` 完全匹配 |
| 构建默认演练 | `trigger_build` 的 `dryRun` 默认 `true`，必须显式传 `false` 才提交 |
| 并发上限 | 单次构建 ≤5 个 target，串行 + 1s 间隔，防止打爆运维平台队列（真实占用资源） |
| 日志脱敏 | 只记录 `tool` / `app` / `env` / `number` / 耗时，禁止打印 cookie、COOKIE_KEY、完整需求正文（沿用 `index.ts` 现有约定） |
| 不越权 | 不读 `accounts.json` 之外的任何凭据；不写 `data/` 之外任何路径；文件名拼接复用 `normalizeAccount` 的邮箱校验，防路径穿越 |
| 不自动建 MR | 沿用项目约定：只生成 GitLab 预填链接 |

---

## 九、分期实施

### 阶段 0：骨架与身份（0.5 天）

- [ ] `package.json` 加 `@modelcontextprotocol/sdk`、`tsup`；加 `build:mcp` / `mcp`（`tsx src/mcp/bin.ts`）脚本
- [ ] `tsconfig.mcp.json` + `tsup.mcp.config.ts`（alias `@domain/*` → `../mywork/src/*`）
- [ ] `bin.ts` / `server.ts` / `context.ts` / `identity.ts`：能起进程、能注册 1 个 `system_status`、能被 CodeBuddy 调通
- [ ] `store/types.ts` + `cloudFile.ts` + `exportFile.ts`
- [ ] `config.ts`：DEFAULT_* + settings 导出包覆盖

**验收**：在 CodeBuddy 里问「work-tracker 现在什么状态」，`system_status` 正确报出账号、数据源、条数、cookie 有效性。

### 阶段 1：只读能力（1 天）

- [ ] `domain.ts` 引出 `track.ts` / `batch.ts` / `devopsApps.ts` 用到的符号（`overallStatus`、`trackStatus`、`trackBuildEnv`、`startedTracks`、`getMrItems`、`getBuildItems`、`resolveBuildOther`…）
- [ ] `view/list.ts`、`view/detail.ts`、`view/calendar.ts`、`view/hints.ts`
- [ ] 工具：`list_requirements`、`get_requirement`、`release_calendar`、`list_projects`、`list_branches`
- [ ] `actions/artifact.ts` + 工具 `check_build`、`generate_mr_links`
- [ ] Resources 5 个 + Prompt `release-brief`
- [ ] `hints.riskFlags` / `view.detail.nextActions` 单测（`node --test --import tsx`）

**验收**：三条真实问答跑通——
1. 「这周要发版的需求有哪些，哪些有风险？」→ 分组 + 风险项；
2. 「需求 X 到 pre 的 MR 链接给我」→ 每项目一条预填链接，缺 gitUrl 的有明确提示；
3. 「X 项目 test 构建好了没？」→ 状态 + 下载地址 + 记录页链接。

### 阶段 2：写能力（1.5 天，依赖第七章 C 方案）

- [ ] `store` 增加写方法（复用 `writeRequirementDoc` 原子写）
- [ ] `shared/lock.ts`：会话级 `updatedAt` 乐观锁
- [ ] 工具：`trigger_build`、`save_requirement`、`update_track`、`delete_requirement`
- [ ] 写后一致性提示 + `system_status` 增加「写能力/锁状态」
- [ ] 冒烟脚本覆盖：dryRun 不产生副作用、写后 `updatedAt` 变化、并发写被拒绝

**验收**：在 CodeBuddy 里完成「登记需求 → 推进到 test → 触发构建 → 查制品」全链路，且回到页面点「从云端获取数据」后数据一致。

### 阶段 3：可选增强（按需）

- [ ] HTTP transport 挂到 Koa `/mcp`（远程/多设备接入，复用 `accounts.json` 身份）
- [ ] `send_dingtalk_brief`（发版简报推送，复用 `DINGTALK_ROBOT_TOKEN`）
- [ ] 读浏览器 localStorage（CDP 连调试端口）——仅当用户愿意常开调试端口时提供，默认不启用
- [ ] 与 `devops-delivery-platform-plan.md` 的 Phase 1 对齐（多角色、操作留痕）

---

## 十、验收用例（可直接当回归清单）

| # | 用户话术 | 期望工具 | 断言 |
|---|---|---|---|
| 1 | 我这周要发什么版 | `release_calendar` | 分组正确、风险项非空/为空都符合事实 |
| 2 | 哪些需求卡在 test | `list_requirements(env=test)` | 只返回该环境的需求，派生状态与页面一致 |
| 3 | 需求「XX」现在什么进度 | `get_requirement(name)` | 两轨阶段、测试通过标记、下一步动作齐全 |
| 4 | 给我 XX 到 pre 的 MR | `generate_mr_links` | 项目全覆盖（含 `excludeFromBuild` 的），目标分支正确 |
| 5 | 构建 XX 的 test | `trigger_build(dryRun=true)` | 只返回预览，无副作用 |
| 6 | 构建好了吗 | `check_build` | 状态语义正确（0/1/2 → 失败/成功/进行中） |
| 7 | 哪些项目不参与构建 | `list_projects(excludeFromBuild=true)` | 与页面「项目配置」一致 |
| 8 | 你为什么查不到数据 | `system_status` | 明确指出缺账号 / 无 cookie / 云端为空，并给修复路径 |

---

## 十一、风险与对策

| 风险 | 影响 | 对策 |
|---|---|---|
| 云端数据滞后（浏览器未上传） | Agent 答案与页面不一致 | freshness 尾注 + 「云端为空但导出包有数据」强提示；阶段 2 后走数据源上移 |
| MCP 写入被浏览器覆盖 | 数据丢失 | 阶段 2 乐观锁 + 强提示；根治靠第七章 D |
| 领域规则漂移（前端改了，MCP 没跟上） | 状态/范围算错 | MCP 只 import 不复制；`domain.ts` 是唯一出口；前端改 `track.ts` 时 CI 跑 MCP 类型检查 |
| 构建被误触发 | 真实占用运维队列 | 默认 dryRun、写开关、并发上限、确认参数 |
| 工具太多导致模型选错 | 体验差 | 只读 8 个 + 动作 4 个；描述里写清「什么时候用我」与典型问法 |
| `@modelcontextprotocol/sdk` 版本演进 | API 变动 | 锁定 minor 版本，`registerTool` 调用集中在一个 `register.ts`，升级只改一处 |
| Windows 路径与中文目录 | 启动失败 | 配置里用正斜杠绝对路径；`bin.ts` 启动时打印已解析的关键路径便于排障 |

---

## 十二、附录

### 12.1 CodeBuddy 接入配置（示例）

```json
{
  "mcpServers": {
    "work-tracker": {
      "command": "node",
      "args": ["d:/工作/创意/mywork-server/dist/mcp/bin.js"],
      "env": {
        "COOKIE_KEY": "<与 mywork-server 相同的 64 位 hex 密钥>",
        "DEVOPS_ORIGIN": "https://devops.vzan.com",
        "WORK_TRACKER_ACCOUNT": "you@vzan.com",
        "WORK_TRACKER_SETTINGS_FILE": "d:/工作/创意/mywork-server/data/settings.json",
        "WORK_TRACKER_MCP_ALLOW_WRITE": "0"
      }
    }
  }
}
```

> `COOKIE_KEY` 必须与 mywork-server 一致，否则 `accounts.json` 里的 cookie 解不出来（会报「cookie 密文格式不合法 / 解密失败」）。不想复用加密存储时，改用 `WORK_TRACKER_COOKIE` 直接给明文字符串，代价是配置里出现明文凭据。

### 12.2 工具注册骨架（示意）

```ts
// src/mcp/server.ts
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { registerReadTools } from './tools/read.js';
import { registerActionTools } from './tools/actions.js';

export function createServer() {
  const server = new McpServer({ name: 'work-tracker', version: '0.1.0' });

  registerReadTools(server);
  // 写能力默认不注册：模型看不到就不会误调
  if (process.env.WORK_TRACKER_MCP_ALLOW_WRITE === '1') registerActionTools(server);

  return server;
}

// 单个工具示例：参数 schema → 上下文 → 纯函数视图 → 统一格式化
server.registerTool(
  'list_requirements',
  {
    title: '查询需求台账',
    description:
      '按关键词/项目/轨/环境/整体状态/发版日筛选需求，返回精简表格。' +
      '适合回答「这周要上线什么」「哪些需求卡在 test」。数据来自云端副本，末尾会标注更新时间。',
    inputSchema: {
      keyword: z.string().optional(),
      project: z.string().optional(),
      track: z.enum(['weizan', 'star']).optional(),
      env: z.string().optional(),
      overallStatus: z.enum(['开发中', '进行中', '部分上线', '已发布']).optional(),
      releaseDateFrom: z.string().optional(),
      releaseDateTo: z.string().optional(),
      onlyPending: z.boolean().optional(),
      limit: z.number().int().min(1).max(100).default(30),
      format: z.enum(['markdown', 'json']).default('markdown'),
    },
  },
  async (args) => {
    const ctx = await buildContext();
    const rows = filterRequirements(await ctx.store.read(), args, ctx.apps);
    return toToolResult(rows, args.format, ctx.freshness());
  },
);
```

### 12.3 与现有文档的关系

| 文档 | 关系 |
|---|---|
| `架构导读.md` | MCP 复用其领域模型与口径说明；`guide/release-model` Resource 直接取材第三、八章 |
| `plans/dual-track-rework-plan.md` | 双轨规则的权威来源，MCP 不得另立语义 |
| `build-cross-origin-plan.md` | 现有 `/devops-api` 转发链路，MCP 走服务端直连同一上游，不改链路 |
| `dingtalk-build-bridge-plan.md` | 阶段二「上 DB 做共享源」与本规划第七章 D 方案同向，建议合并立项 |
| `devops-delivery-platform-plan.md` | 阶段 3 多角色/留痕的长期方向 |

### 12.4 待确认（落地前需拍板）

1. **写能力是否进首版**：若近期只想要「问得到、算得对」，直接停在阶段 1，收益/成本最优。
2. **账号来源**：是否统一走 `accounts.json`（需 COOKIE_KEY），还是允许 `WORK_TRACKER_COOKIE` 明文。
3. **是否接受读云端副本的数据滞后**（浏览器未上传时 MCP 看不到最新改动）。
4. **是否顺带修 `devopsClient.requestBuildAs` 的 `buildOther` 缺陷**（当前写死为 env，不支持分支配置与项目覆盖；钉钉 `/构建` 也受影响）。
5. **MCP 代码放 `mywork-server/src/mcp/` 是否认可**（备选：独立包 `work-tracker-mcp`，或抽 `packages/shared-domain`）。
