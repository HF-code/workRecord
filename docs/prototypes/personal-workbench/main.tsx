import React, { useEffect, useRef, useState, type ReactElement } from 'react';
import { createRoot } from 'react-dom/client';
import { HashRouter, NavLink, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { App as AntApp, Button, ConfigProvider, Drawer, Empty, Form, Input, Modal, Select, Switch, Tabs, Tag, Tooltip } from 'antd';
import { ArrowLeftOutlined, ArrowRightOutlined, BookOutlined, CheckOutlined, CheckCircleOutlined, ClockCircleOutlined, CodeOutlined, CopyOutlined, FileTextOutlined, FolderOutlined, InboxOutlined, LinkOutlined, LoadingOutlined, PauseOutlined, PlayCircleOutlined, PlusOutlined, SearchOutlined, SettingOutlined, ThunderboltOutlined, AppstoreOutlined, CalendarOutlined, BranchesOutlined, SunOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import { DEV_EVENTS, INITIAL_NOTES, INITIAL_SCHEDULES, INITIAL_TASKS, PHASES, PROJECTS, RESEARCH_EVENTS, type Note, type Project, type Task, type TaskKind } from './model';
import './styles.css';

const DEMO_STEP_MS = 1800;
const NAV_ITEMS = [
  { path: '/', label: '今日', icon: <SunOutlined /> },
  { path: '/tasks', label: '任务', icon: <CheckCircleOutlined /> },
  { path: '/projects', label: '项目', icon: <FolderOutlined /> },
  { path: '/automations', label: '自动化', icon: <ThunderboltOutlined /> },
  { path: '/knowledge', label: '知识', icon: <BookOutlined /> },
];
interface TaskInput { title: string; description: string; project: string; kind: TaskKind }
interface TaskRowProps { task: Task; onOpen: (id: string) => void; onStart: (id: string) => void }

/** 根据任务状态显示带语义色的标记。 */
function Status({ task }: { task: Task }): ReactElement {
  const icon = task.status === '进行中' ? <LoadingOutlined /> : task.status === '已完成' ? <CheckOutlined /> : <span className="status-dot" />;
  return <span className={`status status-${task.status}`}>{icon}{task.status}</span>;
}

/** 任务列表行，同时提供详情入口和主要操作。 */
function TaskRow({ task, onOpen, onStart }: TaskRowProps): ReactElement {
  return <div className="task-row">
    <span className={`task-symbol ${task.kind === '调研' ? 'research-symbol' : ''}`}>{task.kind === '开发' ? <CodeOutlined /> : <FileTextOutlined />}</span>
    <button className="task-title text-button" onClick={() => onOpen(task.id)}><strong>{task.title}</strong><span><span className="mono">{task.id}</span><i />{task.project}<i />{task.source}</span></button>
    <Status task={task} />
    {task.status === '待开始' || task.status === '已停止' ? <Button className="row-action" size="small" icon={<PlayCircleOutlined />} onClick={() => onStart(task.id)}>开始{task.kind === '开发' ? '开发' : '调研'}</Button> : <Button type="text" className="row-action" size="small" onClick={() => onOpen(task.id)}>{task.status === '待验收' ? '查看成果' : '查看详情'} <ArrowRightOutlined /></Button>}
  </div>;
}

/** 独立原型应用，所有操作仅改变当前页面中的演示数据。 */
function Workbench(): ReactElement {
  const navigate = useNavigate();
  const location = useLocation();
  const { message } = AntApp.useApp();
  const [tasks, setTasks] = useState<Task[]>(INITIAL_TASKS);
  const [notes, setNotes] = useState<Note[]>(INITIAL_NOTES);
  const [schedules, setSchedules] = useState(INITIAL_SCHEDULES);
  const [workspace, setWorkspace] = useState('全部空间');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('全部');
  const [knowledgeTab, setKnowledgeTab] = useState('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [noteId, setNoteId] = useState<string | null>(null);
  const [projectName, setProjectName] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [quickInput, setQuickInput] = useState('');
  const [quickProject, setQuickProject] = useState('Leaf Notes');
  const [detailTab, setDetailTab] = useState('overview');
  const [supplementOpen, setSupplementOpen] = useState(false);
  const [supplement, setSupplement] = useState('');
  const [form] = Form.useForm<TaskInput>();
  const weekStart = dayjs().subtract((dayjs().day() + 6) % 7, 'day');
  const counter = useRef(24);
  const active = tasks.find((task) => task.status === '进行中');
  const selected = tasks.find((task) => task.id === selectedId);
  const selectedNote = notes.find((note) => note.id === noteId);
  const selectedProject = PROJECTS.find((project) => project.name === projectName);
  const visibleTasks = tasks.filter((task) => (workspace === '全部空间' || task.workspace === workspace) && `${task.title}${task.project}${task.id}`.toLowerCase().includes(search.toLowerCase()));
  const reviewTasks = visibleTasks.filter((task) => task.status === '待验收');
  const pendingTasks = visibleTasks.filter((task) => ['待开始', '已停止', '进行中'].includes(task.status));
  const visibleNotes = notes.filter((note) => (workspace === '全部空间' || note.workspace === workspace) && `${note.title}${note.summary}`.toLowerCase().includes(search.toLowerCase()));
  const inboxCount = notes.filter((note) => !note.collected).length;
  const pageLabel = NAV_ITEMS.find((item) => item.path === location.pathname)?.label ?? '今日';

  // 演示进度由计时器推进；离开详情不会停止，组件卸载时清理计时器。
  useEffect(() => {
    if (!active) return;
    const timer = window.setInterval(() => {
      setTasks((current) => current.map((task) => task.id === active.id && task.status === '进行中' ? { ...task, step: Math.min(task.step + 1, PHASES.length), status: task.step + 1 >= PHASES.length ? '待验收' : '进行中' } : task));
    }, DEMO_STEP_MS);
    return () => window.clearInterval(timer);
  }, [active?.id]);

  // 调研结束即进入收集箱，无需先验收；按任务 ID 去重。
  useEffect(() => {
    const reports = tasks.filter((task) => task.kind === '调研' && task.status === '待验收').map((task) => ({ id: `run-${task.id}`, title: `${task.title} · 调研报告`, summary: '按已配置的资料源整理更新，保留参考链接、适用范围及后续行动。这是交互原型中的示例报告。', workspace: task.workspace, tag: '调研报告', collected: false }));
    if (reports.length) setNotes((current) => [...reports.filter((report) => !current.some((note) => note.id === report.id)), ...current]);
  }, [tasks]);

  /** 打开任务详情，默认展示任务概览。 */
  function openTask(id: string): void { setSelectedId(id); setDetailTab(tasks.some((task) => task.id === id && ['待验收', '已完成'].includes(task.status)) ? 'result' : 'overview'); }
  /** 模拟串行执行任务，阻止重复开始和同时执行。 */
  function startTask(id: string): void {
    if (active && active.id !== id) { void message.info('演示执行器正在忙，请先等待或停止当前任务'); openTask(active.id); return; }
    const target = tasks.find((task) => task.id === id);
    if (!target || target.status === '进行中') return;
    setTasks((current) => current.map((task) => task.id === id ? { ...task, status: '进行中', step: 0 } : task));
    openTask(id);
    void message.success('模拟执行已开始，约 9 秒后可查看成果');
  }
  /** 从表单或快速输入创建演示任务并返回详情。 */
  function createTask(values: TaskInput): void {
    const title = values.title.trim();
    if (!title) { void message.warning('先写下你想完成的事情'); return; }
    const project = PROJECTS.find((item) => item.name === values.project) ?? PROJECTS[1];
    const task: Task = { id: `T-${String(counter.current++).padStart(3, '0')}`, title, description: values.description?.trim() || title, project: project.name, workspace: project.workspace, kind: values.kind, status: '待开始', source: '工作台创建', step: 0, checks: ['按任务说明完成目标', '提供成果与验证说明', '由我确认后完成任务'] };
    setTasks((current) => [task, ...current]); setCreateOpen(false); setQuickInput(''); form.resetFields(); setWorkspace('全部空间'); setSearch(''); openTask(task.id);
    void message.success('已登记，准备好后可以开始执行');
  }
  /** 模拟登记一次调研；完成后可将报告收录到知识。 */
  function runResearch(title: string): void {
    if (active) { void message.info('当前有任务执行中，请稍后再运行调研'); return; }
    const id = `T-${String(counter.current++).padStart(3, '0')}`;
    setTasks((current) => [{ id, title, description: '读取已配置的官方资料源，比较更新，整理附有来源和适用范围的调研报告。', project: '前端观察', workspace: '个人', kind: '调研', status: '进行中', source: '自动化 · 手动运行一次', step: 0, checks: ['记录来源与获取时间', '过滤重复信息', '区分来源事实与个人建议'] }, ...current]);
    openTask(id);
  }
  /** 将成果收录到当前原型的知识列表，按稳定 ID 避免重复。 */
  function collectNote(note: Note): void {
    setNotes((current) => current.some((item) => item.id === note.id) ? current.map((item) => item.id === note.id ? { ...item, collected: true } : item) : [{ ...note, collected: true }, ...current]);
    void message.success('已收录到知识库（演示数据）');
  }
  /** 生成与所选任务关联的演示笔记。 */
  function noteFromTask(task: Task): Note {
    return { id: `run-${task.id}`, title: task.kind === '调研' ? `${task.title} · 调研报告` : `${task.title} · 实现记录`, summary: task.kind === '调研' ? '按已配置的资料源整理更新，保留参考链接、适用范围及后续行动。这是交互原型中的示例报告。' : `${task.description} 本记录展示任务目标、修改说明和验证过程，便于后续复用。`, workspace: task.workspace, tag: task.kind === '调研' ? '调研报告' : '开发经验', collected: false };
  }
  /** 验收结束后同步更新任务，并保留展示成果。 */
  function acceptTask(task: Task): void {
    setTasks((current) => current.map((item) => item.id === task.id ? { ...item, status: '已完成' } : item));
    const note = noteFromTask(task);
    setNotes((current) => current.some((item) => item.id === note.id) ? current : [note, ...current]);
    void message.success('任务已完成，执行总结已放入知识收集箱');
  }
  /** 复制成果摘要；剪贴板不可用时给出可操作的提示。 */
  function copySummary(task: Task): void {
    if (!navigator.clipboard) { void message.info('浏览器暂不支持复制，请选择文本复制'); return; }
    void navigator.clipboard.writeText(`${task.title}\n${task.description}`).then(() => message.success('成果摘要已复制')).catch(() => message.info('浏览器暂不支持复制，请选择文本复制'));
  }
  /** 将新的说明加入任务并回到待开始，不自动执行。 */
  function saveSupplement(): void {
    if (!selected || !supplement.trim()) return;
    setTasks((current) => current.map((task) => task.id === selected.id ? { ...task, description: `${task.description}\n\n补充说明：${supplement.trim()}`, status: '待开始', step: 0 } : task));
    setSupplement(''); setSupplementOpen(false); void message.success('说明已保存，可以重新开始开发');
  }

  const taskRows = (items: Task[]): ReactElement => <div className="task-list">{items.length ? items.map((task) => <TaskRow key={task.id} task={task} onOpen={openTask} onStart={startTask} />) : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="这里暂时没有任务" />}</div>;
  const noteCards = (items: Note[]): ReactElement => <div className="notes-grid">{items.length ? items.map((note) => <button className="note-card text-button" key={note.id} onClick={() => setNoteId(note.id)}><span className="note-top"><FileTextOutlined /><span>{note.tag}</span>{!note.collected && <em>待收录</em>}</span><h3>{note.title}</h3><p>{note.summary}</p><span className="note-bottom">{note.workspace}空间 <span>Markdown <ArrowRightOutlined /></span></span></button>) : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="还没有相关笔记" />}</div>;
  const projectTile = (project: Project): ReactElement => <button className="project-tile text-button" key={project.name} onClick={() => setProjectName(project.name)}><span className="project-avatar" style={{ background: project.color }}>{project.initials}</span><span><strong>{project.name}</strong><small>{project.description}</small><em>{project.stack}</em></span><ArrowRightOutlined /></button>;

  return <div className="shell">
    <aside className="sidebar">
      <NavLink to="/" className="brand"><span className="brand-mark"><BranchesOutlined /></span><span>栖木<small>PERSONAL WORKBENCH</small></span></NavLink>
      <div className="workspace-switch"><span className="workspace-icon"><AppstoreOutlined /></span><Select aria-label="工作空间" variant="borderless" value={workspace} onChange={setWorkspace} options={['全部空间', '工作', '个人'].map((value) => ({ value, label: value === '全部空间' ? '我的工作空间' : `${value}空间` }))} /></div>
      <div className="nav-label">WORKSPACE</div>
      <nav>{NAV_ITEMS.map((item) => <NavLink end={item.path === '/'} to={item.path} key={item.path} onClick={() => { setSearch(''); setFilter('全部'); }} className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}>{item.icon}<span>{item.label}</span>{item.path === '/tasks' && <em>{tasks.filter((task) => task.status !== '已完成').length}</em>}{item.path === '/knowledge' && inboxCount > 0 && <span className="nav-dot" />}</NavLink>)}</nav>
      <div className="sidebar-projects"><div className="nav-label">我的项目 <Tooltip title="查看项目配置"><button aria-label="查看项目" className="text-button" onClick={() => navigate('/projects')}><PlusOutlined /></button></Tooltip></div>{PROJECTS.filter((project) => workspace === '全部空间' || project.workspace === workspace).map((project, index) => <button className="sidebar-project text-button" key={project.name} onClick={() => setProjectName(project.name)}><span className={`project-dot dot-${index}`} />{project.name}<span className="workspace-short">{project.workspace}</span></button>)}</div>
      <button className="sidebar-guide text-button" onClick={() => setGuideOpen(true)}><span className="guide-icon"><ThunderboltOutlined /></span><strong>让 AI 接过下一件事</strong><p>从一句话，到一个完成的任务。</p><span>了解工作方式 <ArrowRightOutlined /></span></button>
      <div className="sidebar-bottom"><button className="text-button settings-button" onClick={() => setSettingsOpen(true)}><SettingOutlined /> 工作台设置</button><div className="profile"><span className="avatar">Y</span><span><strong>我的工作台</strong><small>留一点时间给创造</small></span><span className="online-dot" /></div></div>
    </aside>
    <div className="main-shell">
      <header className="topbar"><span className="breadcrumb">我的空间 <span>/</span> <strong>{pageLabel}</strong></span><div className="topbar-right"><Input className="global-search" aria-label="搜索任务和知识" prefix={<SearchOutlined />} placeholder="搜索任务、知识…" value={search} allowClear onChange={(event) => { setSearch(event.target.value); if (!['/tasks', '/knowledge'].includes(location.pathname)) navigate('/tasks'); }} /><span className="prototype-pill">交互原型</span><button className="top-avatar text-button" onClick={() => setGuideOpen(true)} aria-label="原型使用说明">Y</button></div></header>
      <main className="main-content"><Routes>
        <Route path="/" element={<>
          <div className="page-heading"><div><div className="eyebrow">YOUR SPACE TO MAKE THINGS HAPPEN</div><h1>把精力，留给创造<span className="heading-dot">。</span></h1><p>任务有人接，进度看得见，经验留得下。</p></div><Button type="primary" icon={<PlusOutlined />} onClick={() => setCreateOpen(true)}>新建任务</Button></div>
          <div className="today-layout"><section className="today-main">
            <div className="capture-box"><div className="capture-label"><span className="little-spark"><ThunderboltOutlined /></span>把下一件事交给工作台<span>先记下来，准备好再开始</span></div><Input.TextArea aria-label="快速记录任务" variant="borderless" autoSize={{ minRows: 2, maxRows: 4 }} placeholder="修复一个问题、做一个小功能，或者研究一个想法…" value={quickInput} onChange={(event) => setQuickInput(event.target.value)} /><div className="capture-footer"><Select aria-label="快速任务项目" size="small" variant="borderless" value={quickProject} onChange={setQuickProject} options={PROJECTS.map((project) => ({ value: project.name, label: <><FolderOutlined /> {project.name}</> }))} /><span>也可以在 CodeBuddy 中通过 MCP 登记</span><Button size="small" className="capture-submit" aria-label="登记任务" icon={<ArrowRightOutlined />} onClick={() => createTask({ title: quickInput, description: quickInput, project: quickProject, kind: quickProject === '前端观察' ? '调研' : '开发' })} /></div></div>
            <div className="section-heading"><h2>需要你看一眼 <span className="count-pill">{reviewTasks.length}</span></h2><span className="section-note">AI 已完成，等你做最后确认</span></div>
            {reviewTasks.length ? reviewTasks.map((task) => <div className="review-card" key={task.id}><span className="review-icon"><CheckOutlined /></span><div><span className="small-label">待验收 <span>·</span> {task.project}</span><h3>{task.title}</h3><p>{task.kind === '开发' ? '代码修改和检查已完成，花一分钟看看成果。' : '资料已整理成报告，看看哪些值得留下。'}</p><span className="review-proof"><CheckCircleOutlined /> {task.kind === '开发' ? '类型检查通过' : '保留来源说明'} <span>·</span> <CheckCircleOutlined /> {task.kind === '开发' ? '项目构建通过' : '报告进入收集箱'} <em>模拟结果</em></span></div><Button onClick={() => openTask(task.id)}>查看成果 <ArrowRightOutlined /></Button></div>) : <div className="all-clear"><CheckCircleOutlined /> 暂无待验收任务，可以专注下一件事。</div>}
            <div className="section-heading task-section-heading"><h2>接下来做什么 <span className="count-pill">{pendingTasks.length}</span></h2><button className="subtle-link text-button" onClick={() => navigate('/tasks')}>全部任务 <ArrowRightOutlined /></button></div>
            {taskRows(pendingTasks)}
            <div className="section-heading"><h2>最近留下的知识</h2><button className="subtle-link text-button" onClick={() => navigate('/knowledge')}>知识库 <ArrowRightOutlined /></button></div>
            {noteCards(visibleNotes.slice(0, 2))}
          </section><aside className="today-rail">
            <div className="date-block"><span className="date-line">{dayjs().format('YYYY.MM.DD')} <span>·</span> {['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'][dayjs().day()]}</span><div className="week-strip">{['一', '二', '三', '四', '五', '六', '日'].map((value, index) => <span className={index === (dayjs().day() + 6) % 7 ? 'current' : ''} key={value}><small>{value}</small><b>{weekStart.add(index, 'day').format('D')}</b></span>)}</div></div>
            <div className="rail-section"><div className="rail-title"><h3>执行器</h3><Tag bordered={false} color="success">演示在线</Tag></div><div className="runner-row"><span className="runner-icon"><CodeOutlined /></span><div><strong>本地开发电脑</strong><small>CodeBuddy · 模拟连接</small></div><span className="online-dot" /></div><div className="runner-bottom"><span>{active ? '正在执行 1 个任务' : '准备好接收任务'}</span><span className="mono">{active ? '1' : '0'} / 1</span></div>{active && <button className="running-link text-button" onClick={() => openTask(active.id)}><LoadingOutlined /> {active.title}<ArrowRightOutlined /></button>}</div>
            <div className="rail-section"><div className="rail-title"><h3>自动为你留意</h3><button className="text-button" aria-label="查看自动化" onClick={() => navigate('/automations')}><ArrowRightOutlined /></button></div>{schedules.map((schedule) => <button key={schedule.id} className="schedule-mini text-button" onClick={() => navigate('/automations')}><span className="schedule-mini-icon"><CalendarOutlined /></span><span><strong>{schedule.title}</strong><small>{schedule.enabled ? schedule.frequency : '已暂停'}</small></span><span className={`tiny-dot ${schedule.enabled ? 'enabled' : ''}`} /></button>)}<p className="rail-hint">本机在线时运行，错过后合并补跑。</p></div>
            <div className="knowledge-prompt"><span className="knowledge-prompt-icon"><InboxOutlined /></span><div><strong>{inboxCount} 份新内容，等你收录</strong><p>有用的东西，值得留下来。</p></div><button className="text-button" aria-label="查看知识收集箱" onClick={() => { setKnowledgeTab('inbox'); navigate('/knowledge'); }}><ArrowRightOutlined /></button></div>
            <div className="rail-quote"><span>MAKE ROOM<br />FOR THE GOOD WORK.</span><div className="sprout-art"><span /><span /><i /></div><p>少一些来回切换，<br />多一些心无旁骛。</p></div>
          </aside></div>
        </>} />
        <Route path="/tasks" element={<><div className="page-heading"><div><div className="eyebrow">A LITTLE LESS TO KEEP IN MIND</div><h1>每一件事，都有着落。</h1><p>从一个想法开始，在这里看到它完成。</p></div><Button type="primary" icon={<PlusOutlined />} onClick={() => setCreateOpen(true)}>新建任务</Button></div><div className="page-toolbar"><div className="filter-tabs">{['全部', '待开始', '进行中', '待验收', '已完成'].map((value) => <button key={value} className={`text-button ${filter === value ? 'selected' : ''}`} onClick={() => setFilter(value)}>{value}<span>{visibleTasks.filter((task) => value === '全部' || task.status === value).length}</span></button>)}</div><span className="section-note">点击任务查看完整执行记录</span></div>{taskRows(visibleTasks.filter((task) => filter === '全部' || task.status === filter))}<div className="bottom-note"><LinkOutlined /> CodeBuddy 中登记的任务，也会出现在这里。<button className="text-button subtle-link" onClick={() => setGuideOpen(true)}>了解接入方式 <ArrowRightOutlined /></button></div></>} />
        <Route path="/projects" element={<><div className="page-heading"><div><div className="eyebrow">CONTEXT MAKES THE DIFFERENCE</div><h1>你的项目，各有天地。</h1><p>让 AI 知道在哪里工作，也知道该遵守什么。</p></div><Button icon={<SettingOutlined />} onClick={() => setSettingsOpen(true)}>执行配置</Button></div><div className="section-heading"><h2>项目目录 <span className="count-pill">{PROJECTS.filter((project) => workspace === '全部空间' || project.workspace === workspace).length}</span></h2><span className="section-note">工作与个人资料按空间区分</span></div><div className="project-list">{PROJECTS.filter((project) => workspace === '全部空间' || project.workspace === workspace).map(projectTile)}</div><div className="connection-block"><div className="connection-icon"><BranchesOutlined /></div><div><span className="eyebrow">CONNECTED, WHEN YOU NEED IT</span><h3>工作台负责执行，work-tracker 负责交付。</h3><p>公司需求、MR、构建和制品继续留在原系统。后续通过连接器关联，不影响个人项目使用。</p></div><Tag>后续接入</Tag></div></>} />
        <Route path="/automations" element={<><div className="page-heading"><div><div className="eyebrow">GOOD ROUTINES, QUIETLY RUNNING</div><h1>你关心的，替你留意。</h1><p>让例行的事情按时发生，把有用的结果送到面前。</p></div><Button onClick={() => setGuideOpen(true)} icon={<ClockCircleOutlined />}>查看运行方式</Button></div><div className="automation-info"><ClockCircleOutlined /><span>时区 Asia/Shanghai · 本机在线时执行 · 错过的任务合并补跑一次</span><span className="demo-small">此处定时运行仅作界面演示</span></div><div className="automation-list">{schedules.map((schedule) => <section className="automation-card" key={schedule.id}><div className="automation-card-top"><span className="automation-icon"><ThunderboltOutlined /></span><div><h2>{schedule.title}</h2><p>{schedule.description}</p></div><Switch aria-label={`${schedule.title}启停`} checked={schedule.enabled} onChange={(checked) => setSchedules((current) => current.map((item) => item.id === schedule.id ? { ...item, enabled: checked } : item))} /></div><div className="source-tags">{schedule.sources.map((source) => <Tag key={source}>{source}</Tag>)}</div><div className="automation-card-footer"><span><CalendarOutlined /> {schedule.frequency}<i />{schedule.enabled ? `下次：${schedule.next}` : '规则已暂停'}</span><Button icon={<PlayCircleOutlined />} onClick={() => runResearch(schedule.title)}>运行一次</Button></div></section>)}</div><div className="bottom-note"><FileTextOutlined /> 每次运行都留有任务记录，报告会进入知识收集箱。</div></>} />
        <Route path="/knowledge" element={<><div className="page-heading"><div><div className="eyebrow">THINGS WORTH KEEPING</div><h1>让经验，慢慢长出来。</h1><p>开发时踩过的坑，研究时闪过的念头，都有地方安放。</p></div><Tag className="local-tag"><FolderOutlined /> 本地 Markdown</Tag></div><div className="page-toolbar"><div className="filter-tabs">{[{ key: 'all', label: '全部内容' }, { key: 'inbox', label: '收集箱' }, { key: 'collected', label: '已收录' }].map((item) => <button key={item.key} className={`text-button ${knowledgeTab === item.key ? 'selected' : ''}`} onClick={() => setKnowledgeTab(item.key)}>{item.label}<span>{visibleNotes.filter((note) => item.key === 'all' || (item.key === 'collected' ? note.collected : !note.collected)).length}</span></button>)}</div><span className="section-note">生成内容先进入收集箱，确认后再收录</span></div>{noteCards(visibleNotes.filter((note) => knowledgeTab === 'all' || (knowledgeTab === 'collected' ? note.collected : !note.collected)))}<div className="bottom-note"><BookOutlined /> 知识保存在你自己的目录，随时可以用喜欢的编辑器打开。<span className="demo-small">原型不实际写入文件</span></div></>} />
        <Route path="*" element={<Empty description="页面不存在"><Button onClick={() => navigate('/')}>返回今日</Button></Empty>} />
      </Routes><footer className="page-footer"><span><span className="tiny-dot enabled" /> 本地优先 · 为自己而造</span><span>栖木 WORKBENCH <span className="mono">/ v0.1 prototype</span></span></footer></main>
    </div>

    <Drawer width={700} open={!!selected} onClose={() => setSelectedId(null)} title={<span className="drawer-title"><span className="mono">{selected?.id}</span><span>任务详情</span><Tag>模拟执行</Tag></span>} footer={selected && <div className="drawer-footer"><span>{selected.status === '已完成' ? '已验收 · 成果保留在任务记录中' : selected.status === '进行中' ? '正在模拟执行，不会修改真实文件' : '由你决定何时开始，何时完成。'}</span><div>{selected.status === '进行中' ? <Button danger icon={<PauseOutlined />} onClick={() => setTasks((current) => current.map((task) => task.id === selected.id ? { ...task, status: '已停止' } : task))}>停止执行</Button> : <>{selected.status === '待验收' && <Button type="primary" icon={<CheckOutlined />} onClick={() => acceptTask(selected)}>验收通过</Button>}{['待开始', '已停止'].includes(selected.status) && <Button type="primary" icon={<PlayCircleOutlined />} onClick={() => startTask(selected.id)}>开始{selected.kind === '开发' ? '开发' : '调研'}</Button>}</>}</div></div>}>
      {selected && <><div className="detail-heading"><div><Tag>{selected.workspace}空间</Tag><Tag>{selected.project}</Tag></div><h2>{selected.title}</h2><div className="detail-meta"><Status task={selected} /><span>{selected.source}</span></div></div><Tabs activeKey={detailTab} onChange={setDetailTab} items={[
        { key: 'overview', label: '任务概览', children: <><section className="detail-section"><div className="detail-section-title"><h3>目标与说明</h3><Button type="text" size="small" disabled={selected.status === '进行中'} onClick={() => setSupplementOpen(true)}>补充说明</Button></div><p className="task-description">{selected.description}</p></section><section className="detail-section"><h3>验收条件</h3><ul className="check-list">{selected.checks.map((check) => <li key={check}><CheckCircleOutlined /> {check}</li>)}</ul></section><div className="context-note"><BranchesOutlined /><div><strong>{selected.kind === '开发' ? '在独立工作目录中执行' : '仅查询已配置的公开资料源'}</strong><p>{selected.kind === '开发' ? '遵循项目规则，完成后由你查看差异并验收。' : '报告保留来源与时间，适用建议需要你结合项目判断。'}</p></div></div>{selected.step > 0 || selected.status === '进行中' ? renderTimeline(selected) : <div className="ready-state"><span><PlayCircleOutlined /></span><h3>一切就绪，等你开始。</h3><p>点击下方按钮，体验一次完整的模拟执行。</p></div>}</> },
        { key: 'execution', label: '执行记录', children: renderTimeline(selected) },
        { key: 'result', label: '成果与差异', children: selected.status === '待验收' || selected.status === '已完成' ? <><div className="result-banner"><CheckCircleOutlined /><div><h3>{selected.kind === '开发' ? '开发完成，等你确认' : '调研报告已整理'}</h3><p>以下为演示成果，用于体验验收流程。</p></div></div><section className="detail-section"><h3>{selected.kind === '开发' ? '修改摘要' : '报告摘要'}</h3><p>{selected.kind === '开发' ? '补齐目标交互与边界处理，保留已有功能；已整理修改记录与验证步骤。' : '已比较指定资料源，筛选相关内容，区分来源信息与项目采用建议。'}</p></section>{selected.kind === '开发' ? <><div className="diff-panel"><div><FileTextOutlined /> src/features/{selected.project === 'Leaf Notes' ? 'editor/AutoSave.tsx' : 'orders/SearchForm.tsx'}<span>+ 24 <em>− 6</em></span></div><pre><span className="diff-muted">  {'// 根据交互更新数据，处理重置与边界情况'}</span>{'\n'}<span className="diff-add">+ const handleChange = (value: string) =&gt; {'\n'}+   updateQuery(value.trim());{'\n'}+   resetPagination();{'\n'}+ {'}'};</span></pre></div><div className="check-results"><span><CheckCircleOutlined /> TypeScript 检查通过 <em>退出码 0 · 模拟</em></span><span><CheckCircleOutlined /> npm run build 通过 <em>退出码 0 · 模拟</em></span></div></> : <div className="report-excerpt"><h3>先看变化，再决定是否采用</h3><p>关注发布记录中的兼容性说明。优先验证与当前依赖和使用方式有关的变更，避免为了更新而更新。</p><div className="source-list"><span><LinkOutlined /> React 官方博客</span><span><LinkOutlined /> Vite 发布记录</span><span><LinkOutlined /> TypeScript 官方文档</span></div><small>内容与来源关联为示例，未实际联网采集。</small></div>}<div className="result-actions"><Button icon={<BookOutlined />} onClick={() => collectNote(noteFromTask(selected))}>收录为知识</Button><Button icon={<CopyOutlined />} onClick={() => copySummary(selected)}>复制摘要</Button></div></> : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="执行完成后，成果与验证记录会出现在这里" /> },
      ]} /></>}
    </Drawer>

    <Drawer width={660} title={<span className="drawer-title"><BookOutlined /> 知识阅读 <Tag>示例内容</Tag></span>} open={!!selectedNote} onClose={() => setNoteId(null)} footer={selectedNote && <div className="drawer-footer"><span>{selectedNote.collected ? '已收录 · 可在后续任务中引用' : 'AI 草稿 · 收录前请确认内容'}</span><Button type="primary" disabled={selectedNote.collected} icon={<CheckOutlined />} onClick={() => collectNote(selectedNote)}>{selectedNote.collected ? '已收录' : '收录到知识库'}</Button></div>}>
      {selectedNote && <article className="reading-view"><div className="reading-meta">{selectedNote.workspace}空间 <span>·</span> {selectedNote.tag} <span>·</span> Markdown</div><h1>{selectedNote.title}</h1><p className="reading-lead">{selectedNote.summary}</p><div className="reading-callout">这是一份交互演示内容。正式版会保留真实来源、时间和关联任务。</div><h2>为什么值得留下</h2><p>把零散的信息放回实际项目的上下文里，才容易在下一次遇到相同问题时派上用场。记录目标、判断依据和验证方式，比只保留结论更有价值。</p><h2>可以直接复用的做法</h2><ol><li>先确认当前项目的实际约束和已有实现。</li><li>把要解决的问题写成可以验证的条件。</li><li>保留尝试过程和结果，注明哪些仍需验证。</li></ol><h2>参考与关联</h2><div className="source-list"><span><LinkOutlined /> {selectedNote.tag === '调研报告' ? '官方资料源 · 示例关联' : '相关开发任务与验证记录'}</span><span><FolderOutlined /> knowledge/{selectedNote.workspace === '工作' ? 'work' : 'personal'}/{selectedNote.id}.md</span></div><div className="reading-bottom">收录意味着值得保留，内容仍需结合使用场景判断。</div></article>}
    </Drawer>

    <Drawer width={600} title="项目上下文" open={!!selectedProject} onClose={() => setProjectName(null)}>{selectedProject && <><div className="project-detail-head"><span className="project-avatar" style={{ background: selectedProject.color }}>{selectedProject.initials}</span><h2>{selectedProject.name}</h2><p>{selectedProject.description}</p><Tag>{selectedProject.workspace}空间</Tag><Tag>{selectedProject.stack}</Tag></div><section className="detail-section"><h3>执行上下文 <span className="demo-small">配置示例</span></h3><dl className="config-list"><dt>项目路径</dt><dd className="mono">{selectedProject.path}</dd><dt>基线分支</dt><dd>main</dd><dt>检查命令</dt><dd className="mono">npm run build</dd><dt>执行规则</dt><dd>读取项目 AGENTS.md · 独立工作目录 · 完成后验收</dd></dl></section><section className="detail-section"><h3>关联任务</h3>{tasks.filter((task) => task.project === selectedProject.name).map((task) => <button className="project-task text-button" key={task.id} onClick={() => { setProjectName(null); openTask(task.id); }}><span>{task.title}</span><Status task={task} /><ArrowRightOutlined /></button>)}</section><Button type="primary" icon={<PlusOutlined />} onClick={() => { setProjectName(null); form.setFieldsValue({ project: selectedProject.name, kind: selectedProject.name === '前端观察' ? '调研' : '开发' }); setCreateOpen(true); }}>为这个项目创建任务</Button></>}</Drawer>

    <Modal title="记下下一件事" open={createOpen} onCancel={() => setCreateOpen(false)} footer={null} width={570} destroyOnClose><p className="modal-intro">把目标说清楚。登记后，由你决定何时开始。</p><Form form={form} layout="vertical" initialValues={{ project: 'Leaf Notes', kind: '开发' }} onFinish={createTask}><Form.Item label="任务名称" name="title" rules={[{ required: true, whitespace: true, message: '写下想完成的事情' }]}><Input placeholder="例如：给笔记编辑器增加自动保存" maxLength={100} /></Form.Item><div className="form-two"><Form.Item label="关联项目" name="project" rules={[{ required: true }]}><Select options={PROJECTS.map((project) => ({ value: project.name, label: `${project.name} · ${project.workspace}` }))} /></Form.Item><Form.Item label="任务类型" name="kind"><Select options={[{ value: '开发', label: '开发任务' }, { value: '调研', label: '资料调研' }]} /></Form.Item></div><Form.Item label="目标与补充说明" name="description"><Input.TextArea rows={4} placeholder="希望完成什么？有哪些需要保留的行为？" maxLength={3000} /></Form.Item><div className="modal-footer"><span>仅登记，不立即执行</span><Button type="primary" htmlType="submit" icon={<PlusOutlined />}>登记任务</Button></div></Form></Modal>
    <Modal title="补充任务说明" open={supplementOpen} onCancel={() => setSupplementOpen(false)} onOk={saveSupplement} okText="保存说明" cancelText="取消" okButtonProps={{ disabled: !supplement.trim() }}><p className="modal-intro">保存后回到待开始，你可以再次启动执行。当前为演示，历史执行不真实落盘。</p><Input.TextArea aria-label="补充任务说明内容" value={supplement} onChange={(event) => setSupplement(event.target.value)} rows={5} placeholder="写下需要补充或修改的内容…" maxLength={3000} /></Modal>
    <Modal title="一件事，从这里开始" open={guideOpen} onCancel={() => setGuideOpen(false)} footer={<Button type="primary" onClick={() => { setGuideOpen(false); navigate('/'); }}>开始体验 <ArrowRightOutlined /></Button>} width={600}><div className="guide-steps">{[{ icon: <InboxOutlined />, title: '01 说出目标', text: '在工作台创建任务，或由接入 MCP 的 CodeBuddy 自动登记。' }, { icon: <PlayCircleOutlined />, title: '02 交给 AI 执行', text: '点击开始开发，查看阶段、文件修改和检查记录。' }, { icon: <CheckCircleOutlined />, title: '03 看结果，做确认', text: '验收成果，或补充说明后继续修改。' }, { icon: <BookOutlined />, title: '04 把经验留下', text: '开发总结和定时调研报告，都可以收录到本地知识。' }].map((step) => <div key={step.title}>{step.icon}<span><strong>{step.title}</strong><p>{step.text}</p></span></div>)}</div><div className="reading-callout">这是可点击原型：执行、连接状态、检查和报告均为模拟。不会调用 AI、修改仓库或启动真实定时任务。刷新页面恢复示例。</div></Modal>
    <Modal title="工作台设置" open={settingsOpen} onCancel={() => setSettingsOpen(false)} footer={<Button onClick={() => setSettingsOpen(false)}>关闭</Button>}><div className="settings-section"><h3>执行引擎</h3><Select value="CodeBuddy" style={{ width: '100%' }} options={[{ value: 'CodeBuddy', label: 'CodeBuddy · 原型未连接' }]} /><p>一个本地执行槽位。开发与调研串行运行。</p><h3>知识目录</h3><Input readOnly value="data/knowledge/{workspace}/" prefix={<FolderOutlined />} /><p>正式版可选择本地目录；原型仅保留内存中的演示内容。</p><h3>交付系统</h3><div className="setting-connection"><BranchesOutlined /> work-tracker <Tag>后续接入</Tag></div><h3>演示数据</h3><Button icon={<ArrowLeftOutlined />} onClick={() => { if (active) { void message.info('请先停止当前模拟执行'); return; } setTasks(INITIAL_TASKS); setNotes(INITIAL_NOTES); setSchedules(INITIAL_SCHEDULES); setSearch(''); setWorkspace('全部空间'); setSettingsOpen(false); setSelectedId(null); setNoteId(null); void message.success('演示数据已恢复'); }}>恢复示例数据</Button></div></Modal>
  </div>;

  /** 按任务的实际演示阶段显示时间线与状态。 */
  function renderTimeline(task: Task): ReactElement {
    const events = task.kind === '调研' ? RESEARCH_EVENTS : DEV_EVENTS;
    return <section className="execution-section"><div className="detail-section-title"><h3>执行时间线</h3><span className="demo-small">{task.status === '进行中' ? '模拟进度 · 自动推进' : task.step > 0 ? '模拟执行记录' : '尚未执行'}</span></div><div className="phase-strip">{PHASES.map((phase, index) => <div className={index < task.step ? 'done' : index === task.step && task.status === '进行中' ? 'current' : ''} key={phase}><span>{index < task.step ? <CheckOutlined /> : index + 1}</span><small>{task.kind === '调研' && phase === '修改代码' ? '整理资料' : phase}</small></div>)}</div><div className="timeline">{events.map((event, index) => { const done = index < task.step; const running = index === task.step && task.status === '进行中'; return <div className={`timeline-event ${done ? 'done' : running ? 'running' : 'future'}`} key={event}><span className="timeline-marker">{done ? <CheckOutlined /> : running ? <LoadingOutlined /> : <span />}</span><div><strong>{event}</strong><p>{done ? '已完成 · 演示记录' : running ? '正在执行，请稍候…' : '等待前序步骤'}</p></div><span className="mono">{done ? `00:0${index + 1}` : '—'}</span></div>; })}</div>{task.status === '已停止' && <div className="stopped-note"><PauseOutlined /> 模拟执行已停止，可以补充说明后重新开始。</div>}{(task.status === '待验收' || task.status === '已完成') && <Button block icon={<FileTextOutlined />} onClick={() => setDetailTab('result')}>查看成果与验证记录 <ArrowRightOutlined /></Button>}</section>;
  }
}

/** 为独立原型提供主题、消息容器与独立路由。 */
function PrototypeRoot(): ReactElement {
  return <ConfigProvider theme={{ token: { colorPrimary: '#526b50', colorText: '#2d352d', colorBorder: '#e2e6df', colorBgLayout: '#f7f8f5', borderRadius: 8, controlHeight: 36, fontFamily: '"Segoe UI", "Microsoft YaHei", sans-serif', fontSize: 13 }, components: { Button: { primaryShadow: 'none', defaultShadow: 'none' }, Tabs: { horizontalItemGutter: 30 }, Drawer: { footerPaddingBlock: 18 } } }}><AntApp><HashRouter><Workbench /></HashRouter></AntApp></ConfigProvider>;
}

const root = document.getElementById('root');
if (root) createRoot(root).render(<React.StrictMode><PrototypeRoot /></React.StrictMode>);
