# 栖木 · 个人开发工作台原型

独立的 React + TypeScript + Ant Design 交互原型，依据 `docs/plans/personal-dev-workbench-mvp-plan.md` 制作。命名“栖木”为展示用暂定名。

## 启动与检查

在 `mywork` 根目录复用现有依赖：

```powershell
npx vite --config docs/prototypes/personal-workbench/vite.config.ts
npx tsc --noEmit -p docs/prototypes/personal-workbench/tsconfig.json
npx vite build --config docs/prototypes/personal-workbench/vite.config.ts
```

访问 `http://127.0.0.1:5187`。独立构建输出到 `D:/工作/创意/build/personal-workbench-prototype`，不修改现有 `dist`。

## 可体验内容

- 五个页面：今日、任务、项目、自动化、知识。
- 快速登记/表单新建任务，工作空间筛选与任务搜索。
- 开始模拟开发、约 9 秒内阶段推进、停止、查看成果、验收、补充修改。
- 手动模拟调研，查看报告并收录知识。
- 知识收集箱、已收录筛选、阅读；项目上下文和执行设置查看。

## 原型边界

所有数据保存在页面内存，刷新恢复示例。AI 执行、联网调研、检查结果、连接状态和定时运行均为模拟。不会修改项目代码、创建 Git 分支或注册真实自动化。

只复用依赖，不引入现有 `src` 的路由、Store、交付模型和 API。验收结果用于下一轮调整原型，再进入正式实现。

## 本轮验证

- 原型 TypeScript 严格检查、独立静态构建通过；原项目 `npm run build` 通过，保留产物体积提示。
- 浏览器体验了登记任务、模拟执行至待验收、停止、补充说明、验收与知识收录，以及调研报告进入收集箱。
- 检查了表单创建、任务搜索、项目上下文、自动化启停和窄屏布局；390px 宽下页面无横向溢出。
- 启动命令需在仓库根目录执行；原型只复用本仓库已安装的依赖。
