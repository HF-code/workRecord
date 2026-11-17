---
name: mywork-build-single-step-align
overview: 对齐运维平台（devops.vzan.com）构建接口由「两步式」改为「单步式」的变更：mywork 前端构建改为一歩提交（编号取响应体），mywork-server 中间件收口为协议适配层（含钉钉链路 requestBuildAs 一并改单步），保证前端零环境分支、编号真实、排队重试语义不变。
todos:
  - id: frontend-single-step
    content: 改造 mywork/src/build.ts：requestBuild 改单步 POST，编号取响应体，删除 fetchBuildNumber 并更新 JSDoc
    status: completed
  - id: server-adapter
    content: 在 mywork-server/src/devopsClient.ts 新增 submitBuild 统一适配，requestBuildAs 改单步取响应体编号
    status: completed
  - id: middleware-route
    content: 改造 src/index.ts 构建提交路由经 submitBuild 适配，GET 增加取号兼容降级与提交日志
    status: completed
    dependencies:
      - server-adapter
  - id: dingtalk-fallback
    content: 在 src/dingtalk.ts 适配构建编号缺省回退，保证 createBuildJob 契约与回复文案正确
    status: completed
    dependencies:
      - server-adapter
  - id: docs-update
    content: 更新 mywork/docs/build-cross-origin-plan.md：单步契约、中间件适配职责与决策记录
    status: completed
    dependencies:
      - frontend-single-step
      - server-adapter
      - middleware-route
  - id: verify-link
    content: 两端 npm run build 通过，本地联调验证成功/排队/未登录/钉钉四场景，并用 [mcp:devops] get-records 核对编号一致
    status: completed
    dependencies:
      - frontend-single-step
      - server-adapter
      - middleware-route
      - dingtalk-fallback
---

## 产品概述

mywork（工作记录系统）的构建链路是统一入口。上游运维平台 devops.vzan.com 的构建接口已改逻辑：vzan_crx 扩展已率先对齐为「单步提交」。本次将 mywork 构建链路整体对齐，并把协议差异收口到 mywork-server 中间件层，后端成为唯一的协议适配点。

## 核心功能

- 构建提交改为单步：前端直接提交构建请求，构建编号由响应体返回，不再先查询编号。
- 前端不再感知上游协议形态：后续上游无论是一步还是两步，只在中间件内部适配，前端与调用方零改动。
- 构建编号必须真实：构建成功后的记录页链接使用服务端返回的真实编号。
- 排队行为保持不变：命中「上一任务尚未完成」时沿用原有文案，前端按配置间隔自动重试直至可构建。
- 钉钉构建链路同步对齐：钉钉「/构建」命令走同一套单步提交逻辑，成功回复真实编号，失败/排队文案与网页端一致。
- 制品回查、分支查询、应用列表、钉钉绑定等其他能力行为不变。

## 视觉与交互效果

无新增界面。构建面板与构建任务列表保持现有样式与交互：任务状态仍为「构建中/等待重试/已完成/失败/已取消」，成功后展示的记录页链接指向真实构建编号对应的记录；上游返回的失败或排队文案原样展示。

## 技术栈与现状

- mywork 前端：React 18 + TypeScript + Vite，构建相关请求统一走相对路径 `/devops-api/*`
- mywork-server：Koa2 + TypeScript + Node 18 原生 fetch（ESM），单进程部署，负责静态托管与上游转发
- 上游：`https://devops.vzan.com/deploy/build`（Django + `x-csrftoken` CSRF 校验），cookie 由用户自行写入本站域名后透传
- 本地开发 `vite.config.ts` 的 `/devops-api` 已指向本地 mywork-server，**没有绕过中间件的路径**

## 上游新契约（依据 vzan_crx commit 38d53be，权威参考）

- 单步：直接 `POST /deploy/build`，payload 为 `{ group, app, branch, committed_id, committed_msg, env, build_type, build_other }`，**不含 number**；额外字段（如 `live_dcoker_branch`）需透传
- 成功判定：`status === 200 && body && (body.number || body.app)`；编号取 `body.number`
- 失败文案优先级：`body.detail || body.error_message || body.error || JSON.stringify(body)`，兜底 `HTTP <status>`
- 排队文案保持 `上一任务尚未完成，请耐心等待`（前端 `BUILD_BUSY_DETAIL` 为精确匹配，必须原样透传）
- 旧两步（`GET ...&get_build_number=1` 取号 → POST 带 number）已废弃

## 实施策略

采用「一点转换、多处复用」的三层收敛方案：

1. **前端改为一步**：删除取号请求，编号改由提交响应体返回。收益：每个应用构建少一次上游往返，并彻底消除「取号与提交之间编号漂移」的竞态。
2. **中间件成为唯一协议适配层**：新增统一提交函数 `submitBuild`，负责 payload 规范化（剔除残留 `number`、保留扩展字段、校验 `app`）与响应解析（成功判定 + 文案提取）。未来上游若改回两步或换契约，只改这一个函数，前端与钉钉链路都不感知。
3. **钉钉链路复用同一实现**：`requestBuildAs` 内部调用 `submitBuild`，避免两份协议实现各自漂移（DRY）。
4. **旧入口兼容降级**：中间件对 `get_build_number=1` 保留兼容分支，若上游不再返回纯数字，则回友好提示文案，避免浏览器缓存中的旧版前端出现 `获取构建编号失败：<整段 JSON>` 这类难懂提示。

### 关键取舍

- payload 采用「黑名单剔除 number」而非白名单，保证 `live_dcoker_branch` 等扩展字段不丢失（与 vzan_crx 的透传精神一致）；同时强制校验 `app` 必填，避免脏请求打到上游。
- 中间件不改写其他端点（分支/应用/用户/制品/钉钉），把爆炸半径限制在构建提交一条链路上。
- 上游响应的 `status` 与 JSON body 原样回传（不改状态码、不改文案），这是前端 401/403 判定与排队重试判定继续生效的前提。

### 性能与可靠性

- 构建提交为人工触发，无热路径；改动后每应用构建减少 1 次上游 RTT（两步→一步），链路总耗时下降。
- 制品回查轮询（30s 首查、每 30s 一次、最多 40 次）与钉钉任务轮询策略保持原样，不引入额外开销。
- 沿用现有 15s AbortController 超时与 502 兜底；异常不吞掉上下文，`detail` 可定位。
- 安全：cookie 仅透传，不落盘、不打日志；新增构建提交日志只记录 `app/env/branch/status/number`，禁止打印 cookie 与完整请求体。

## 架构设计

```mermaid
flowchart LR
  A[mywork 前端 build.ts<br/>一步 POST /devops-api/deploy/build] --> B[mywork-server 路由<br/>POST /devops-api/deploy/build]
  C[钉钉 /构建命令<br/>dingtalk.ts] --> D[devopsClient.requestBuildAs]
  B --> E[devopsClient.submitBuild<br/>唯一协议适配点]
  D --> E
  E --> F[上游 POST /deploy/build<br/>单步，响应体返回 number]
  F --> E
  E -->|成功 number / 失败 detail 原样回传| A
  E -->|成功 number / 失败 detail| C
```

变更仅发生在图中 `build.ts`、`index.ts`、`devopsClient.ts`、`dingtalk.ts` 四处；`useBuildTasks.ts`、`queryArtifact`、`buildJobs.ts`、构建页面组件均不动。

## 目录结构

```
d:/工作/创意/mywork/
├── src/
│   └── build.ts                      # [MODIFY] 构建请求改单步。删除 fetchBuildNumber 与两步流程；
│                                     #   requestBuild 直接 POST /devops-api/deploy/build（payload 不含 number），
│                                     #   成功判定 status===200 && (body.number || body.app)，编号取 body.number（Number 归一化，
│                                     #   非法则视为缺省），recordUrl 用真实编号（缺省时退 0，保证链接可用）；
│                                     #   失败 detail 按 detail || error_message || error || JSON.stringify(body) || 'HTTP <status>' 提取，
│                                     #   必须原样保留上游排队文案以匹配 BUILD_BUSY_DETAIL。
│                                     #   保持不变：BuildParams/BuildResult 结构（number 可选）、buildPayload（不含 number）、
│                                     #   resolveBuildBranch、buildRecordUrl、getCsrfToken、fetchArtifact、fetchDevopsApps。
│                                     #   同步更新文件头 JSDoc：一步提交 + 协议差异由 /devops-api 中间件收口。
└── docs/
    └── build-cross-origin-plan.md    # [MODIFY] 方案文档同步：转发端点说明改为单步；补充「中间件为唯一协议适配层」职责与
                                      #   失败文案透传约束；决策记录追加 2026-09-22 一条（对齐上游单步接口，前端改一步）。

d:/工作/创意/mywork-server/
├── src/
│   ├── devopsClient.ts               # [MODIFY] 新增唯一协议适配实现：
│   │                                 #   submitBuild(cookie, payload) → 规范化 payload（剔除 number、保留其余字段含
│   │                                 #   live_dcoker_branch、校验 app）/ devopsHeaders + content-type / 15s 超时 /
│   │                                 #   解析 status 与 body（成功判定与文案优先级同上游契约）/ 返回 { ok, status, detail, number, raw }。
│   │                                 #   requestBuildAs 改为 resolveBuildBranchAs → submitBuild → { ok, branch, status, detail, number, recordUrl }，
│   │                                 #   recordUrl 仅在拿到真实编号时生成；number 允许缺省（类型改可选）。
│   │                                 #   保持不变：BUILD_GROUP、devopsHeaders、fetchWithTimeout、resolveBuildBranchAs、queryArtifact、ArtifactInfo。
│   ├── index.ts                      # [MODIFY] POST /devops-api/deploy/build 由纯透传改为经 submitBuild 适配：
│   │                                 #   取 ctx.headers.cookie 传入（空 cookie 行为不变，上游 401/403 原样返回）；
│   │                                 #   回传上游 status 与 JSON body（不改文案，保证前端判定与排队重试不变）；
│   │                                 #   请求体非法（缺 app）时返回 400 detail；新增构建提交日志（app/env/branch/status/number，禁止 cookie 与 body 全文）。
│   │                                 #   GET /devops-api/deploy/build：分页制品查询参数保持透传；新增 get_build_number 兼容分支，
│   │                                 #   上游未返回纯数字时回 200 + { detail: 构建接口已升级为单步提交，请刷新页面后重试 }，防旧缓存页面出现难懂报错。
│   └── dingtalk.ts                   # [MODIFY] handleBuild 适配 number 可缺省：createBuildJob 的 number 回退 0，
│                                     #   成功回复区分「已提交构建，编号 X」与「已提交构建（编号未返回）」；失败/排队文案沿用现有逻辑不变。
└── (不改：buildJobs.ts 制品轮询、accounts.ts、devopsUser.ts、config.ts、.env.example)
```

## 关键代码结构

```ts
// mywork-server/src/devopsClient.ts —— 唯一协议适配点（mywork 前端与钉钉链路共用）
export interface BuildSubmitResult {
  ok: boolean;
  status: number;
  /** 失败/排队文案，原样取自上游；不得改写（前端按精确文案判定排队重试） */
  detail: string;
  /** 上游响应体返回的真实构建编号；缺省时 undefined */
  number?: number;
  /** 上游原始响应体（透传回前端用） */
  raw?: unknown;
}

/**
 * 单步提交构建（上游当前契约）：POST /deploy/build，编号由响应体返回。
 * 未来上游若变更协议（如改回两步），只在此函数内部适配，调用方不变。
 */
export async function submitBuild(
  cookie: string,
  payload: Record<string, unknown>,
): Promise<BuildSubmitResult>;
```

## 执行注意

- 排队文案 `上一任务尚未完成，请耐心等待` 属于前端精确匹配的契约，中间件与钉钉链路都不得改写、不得包装（不加前缀或标点）。
- 前端 `recordUrl` 必须在成功且拿到编号时使用响应体编号，禁止回退为「本地推算编号」。
- 中间件单进程部署假设：本方案不做跨请求状态缓存；若未来多实例，需另议（当前不需要）。
- 部署侧：mywork 需 `npm run build` 产出新 dist，mywork-server 需 `npm run build` 并重启（参考 `build/部署与重启说明.md`）。
- 遵守仓库规则：改动后执行 `npm run build`（含 tsc 类型检查）通过；不自动提交代码，提交需用户确认。

## Agent Extensions

### MCP

- **devops**
- Purpose: 联调与验收阶段核对构建链路是否真正对齐上游。用 `get-records` 查询目标应用的最新构建记录（分支、构建时间、状态、构建编号），与前端/钉钉拿到的编号做交叉验证；必要时用 `get-build-app` 触发一次对照构建。
- Expected outcome: 证实「前端展示编号与记录页链接编号 = 平台构建记录编号」，且构建状态可正常从进行中变为成功；若编号不一致或构建未真正触发，能立即定位是适配层还是上游行为问题。