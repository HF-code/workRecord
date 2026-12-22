export type Workspace = '工作' | '个人';
export type TaskStatus = '待开始' | '进行中' | '待验收' | '已完成' | '已停止';
export type TaskKind = '开发' | '调研';
export interface Task {
  id: string;
  title: string;
  description: string;
  project: string;
  workspace: Workspace;
  kind: TaskKind;
  status: TaskStatus;
  source: string;
  step: number;
  checks: string[];
}
export interface Project {
  name: string;
  description: string;
  workspace: Workspace;
  color: string;
  initials: string;
  stack: string;
  path: string;
}
export interface Schedule {
  id: string;
  title: string;
  description: string;
  frequency: string;
  next: string;
  sources: string[];
  enabled: boolean;
}
export interface Note {
  id: string;
  title: string;
  summary: string;
  workspace: Workspace;
  tag: string;
  collected: boolean;
}
export const PROJECTS: Project[] = [
  { name: '管理后台', description: '日常业务开发与体验优化', workspace: '工作', color: '#e7eee6', initials: 'AD', stack: 'React · TypeScript', path: 'D:/projects/admin-web' },
  { name: 'Leaf Notes', description: '一个轻量、安静的 Markdown 笔记应用', workspace: '个人', color: '#f1ebdf', initials: 'LN', stack: 'React · Vite · Markdown', path: 'D:/projects/leaf-notes' },
  { name: '前端观察', description: '持续关注技术变化，留下值得复用的知识', workspace: '个人', color: '#e8eaf0', initials: 'FE', stack: '资料 · 技术研究', path: 'knowledge/frontend' },
];
export const INITIAL_TASKS: Task[] = [
  { id: 'T-023', title: '订单列表增加手机号搜索', description: '在订单列表增加手机号筛选，支持回车查询。清空搜索条件后恢复全部订单，保留已有分页和状态筛选逻辑。', project: '管理后台', workspace: '工作', kind: '开发', status: '待开始', source: 'CodeBuddy · MCP 登记', step: 0, checks: ['支持手机号查询与回车搜索', '清空条件后恢复列表并重置分页', '现有筛选功能正常，项目构建通过'] },
  { id: 'T-022', title: '给笔记编辑器加上自动保存', description: '编辑笔记后自动保存，展示保存状态。切换笔记前保留当前内容，避免重复保存。', project: 'Leaf Notes', workspace: '个人', kind: '开发', status: '待验收', source: '工作台创建', step: 5, checks: ['停止输入后自动保存', '显示保存中和已保存状态', '切换笔记不会丢失编辑内容'] },
  { id: 'T-021', title: '整理本周前端工具动态', description: '检查已关注的官方发布记录，筛选与当前项目有关的变化，保留来源与适用范围。', project: '前端观察', workspace: '个人', kind: '调研', status: '已完成', source: '每周前端观察 · 定时任务', step: 5, checks: ['比较指定来源与上次记录', '每条结论附来源', '区分事实与迁移建议'] },
  { id: 'T-020', title: '统一空状态组件', description: '为管理后台整理统一的空状态呈现，覆盖无结果和首次使用场景。', project: '管理后台', workspace: '工作', kind: '开发', status: '已完成', source: '工作台创建', step: 5, checks: ['使用统一组件', '保留页面已有交互', '构建通过'] },
];
export const INITIAL_SCHEDULES: Schedule[] = [
  { id: 's1', title: '每周前端观察', description: '关注的工具有了变化，帮我看看哪些值得留意。', frequency: '每周一 · 09:00', next: '下周一 09:00', sources: ['React', 'Vite', 'TypeScript'], enabled: true },
  { id: 's2', title: '个人项目依赖巡检', description: '看看 Leaf Notes 的依赖更新，整理兼容性提醒。', frequency: '每周五 · 18:00', next: '本周五 18:00', sources: ['GitHub Releases', '项目依赖'], enabled: true },
];
export const INITIAL_NOTES: Note[] = [
  { id: 'n1', title: '本周前端观察：保持关注，按需升级', summary: '把工具发布记录与自己的项目放在一起看，比追逐每个新版本更有用。这里是一份带来源的调研报告示例。', workspace: '个人', tag: '调研报告', collected: false },
  { id: 'n2', title: '表单筛选与分页联动的处理约定', summary: '筛选条件变化时重置页码，清空条件时显式恢复默认值；将请求参数与 UI 状态分开管理。', workspace: '工作', tag: '开发经验', collected: true },
  { id: 'n3', title: '自动保存：从防抖到离开保护', summary: '防抖只解决请求频率。完整的自动保存还需要处理切换文档、乱序响应和离开页面时的未保存内容。', workspace: '个人', tag: '项目笔记', collected: true },
];
export const PHASES = ['准备环境', '分析任务', '修改代码', '运行检查', '整理成果'];
export const DEV_EVENTS = ['读取项目规则与验收条件，准备独立工作目录', '定位相关组件和数据请求，整理修改方案', '修改表单交互与参数处理，保留现有功能', '运行类型检查与项目构建，收集命令结果', '整理文件差异、验证记录与验收说明'];
export const RESEARCH_EVENTS = ['读取关注主题与已配置的资料来源', '获取来源内容，记录链接与采集时间', '比较上次结果，去除重复与无关内容', '核对摘要与原始来源，标记适用范围', '生成报告并放入知识收集箱'];
