import { useMemo, useState } from 'react';
import {
  Alert,
  App as AntdApp,
  Badge,
  Button,
  Card,
  Empty,
  Space,
  Switch,
  Tooltip,
  Typography,
  Upload,
} from 'antd';
import {
  BarChartOutlined,
  CloudDownloadOutlined,
  CloudUploadOutlined,
  ImportOutlined,
  PlusOutlined,
  ToolOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import type { Requirement, RequirementInput, Track } from '../types';
import { exportAll, exportArchive, exportLegacyRaw, findOlderThanOneMonth } from '../export';
import { hasLegacyData, parseImportFile } from '../utils/legacyImport';
import { useDevopsApps, useBuildPlan, useRequirements } from '../hooks/useWorkTracker';
import { useCloudAccount } from '../hooks/useCloudAccount';
import { isCloudAuthError } from '../api/cloudSync';
import { ALL_ENVS, TRACK_LABELS, overallStatus, trackEnvOf } from '../config/track';
import RequirementForm from '../components/RequirementForm';
import RequirementCardGrid from '../components/RequirementCardGrid';
import BuildPanel from '../components/BuildPanel';
import BatchPanel from '../components/BatchPanel';
import StatsBar from '../components/StatsBar';
import ProjectStatsModal from '../components/ProjectStatsModal';
import FilterBar, { type FilterValue } from '../components/FilterBar';
import { useBuildTasks, startBuildTask } from '../hooks/useBuildTasks';
import { getCsrfToken, buildMergeRequestUrl, type BuildEnv } from '../build';
import {
  collectBuildExcludedProjects,
  getBuildItems,
  getMrItems,
  type BuildTarget,
  type MrSkipped,
  type MrTarget,
} from '../batch';
import { openManyTabs } from '../utils/openTabs';
import { loadShowPublished, saveShowPublished } from '../storage';

/** 单次打开 MR 标签页的确认阈值：超过此数量先二次确认，避免一次开过多标签页 */
const MR_OPEN_CONFIRM_THRESHOLD = 10;

/**
 * 云端同步不可用提示：云端数据按「构建用的邮箱」隔离，
 * 拿不到账号身份（未登录运维平台）时不允许上传/获取。
 */
const CLOUD_UNAVAILABLE_HINT = '未识别到账号（构建用的邮箱），云端同步按账号隔离，请先登录运维平台后刷新页面';

const INITIAL_FILTER: FilterValue = {
  project: undefined,
  releaseDate: null,
  keyword: '',
  currentEnv: null,
};

/** 发版日分组结果：date = 'YYYY-MM-DD'（null 组置底） */
interface ReleaseGroup {
  date: string | null;
  reqs: Requirement[];
}

export default function RequirementListPage() {
  const { message, modal } = AntdApp.useApp();
  const {
    requirements,
    upsert,
    update,
    remove,
    removeMany,
    merge,
    migrateLegacy,
    pushToCloud,
    pullFromCloud,
    replaceAll,
  } = useRequirements();
  const devopsApps = useDevopsApps();
  const buildPlan = useBuildPlan();
  const { tasks, activeCount } = useBuildTasks();
  // 云端同步账号（构建用的邮箱）：取不到身份时禁用「上传到云端 / 从云端获取」
  const cloudAccount = useCloudAccount();
  const cloudReady = cloudAccount.status === 'ready';

  // 常驻右侧构建面板（默认展开）
  const [buildPanelOpen, setBuildPanelOpen] = useState(true);
  // 是否显示已发布（整体派生状态 = 已发布的需求）；默认开，开关状态本地记住
  const [showPublished, setShowPublished] = useState<boolean>(() => loadShowPublished());

  /** 切换「显示已发布」：立即落 localStorage，刷新后保持 */
  const handleToggleShowPublished = (on: boolean) => {
    setShowPublished(on);
    saveShowPublished(on);
  };

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Requirement | null>(null);
  const [statsOpen, setStatsOpen] = useState(false);
  const [filter, setFilter] = useState<FilterValue>(INITIAL_FILTER);
  // 旧版数据提示条：仅提示用户走「导出旧数据 → 导入数据」闭环，不自动改动数据；关闭后不再打扰
  const [legacyNoticeClosed, setLegacyNoticeClosed] = useState(false);
  const legacyDataDetected = useMemo(() => hasLegacyData(requirements), [requirements]);

  // 批量选择状态：卡片勾选 + 面板 X 的临时排除
  const [selectedReqIds, setSelectedReqIds] = useState<Set<string>>(new Set());
  const [batchExcluded, setBatchExcluded] = useState<Record<string, string[]>>({});
  const [batchBuilding, setBatchBuilding] = useState(false);

  const filtered = useMemo(() => {
    const kw = filter.keyword.trim().toLowerCase();
    return requirements.filter((r) => {
      // 不显示已发布时，过滤掉整体派生状态为已发布的需求
      if (!showPublished && overallStatus(r) === '已发布') return false;
      if (filter.project && !r.items.some((it) => it.project === filter.project)) return false;
      if (filter.releaseDate && r.releaseDate !== filter.releaseDate) return false;
      // 已达环境筛选（任一轨当前阶段命中）
      if (
        filter.currentEnv &&
        trackEnvOf(r, 'weizan') !== filter.currentEnv &&
        trackEnvOf(r, 'star') !== filter.currentEnv
      ) {
        return false;
      }
      if (kw && !r.name.toLowerCase().includes(kw)) return false;
      return true;
    });
  }, [requirements, filter, showPublished]);

  /** 发版日期下拉选项：全部需求已填日期去重（降序，新→旧） */
  const dateOptions = useMemo(() => {
    const set = new Set<string>();
    for (const r of requirements) if (r.releaseDate) set.add(r.releaseDate);
    return [...set].sort((a, b) => b.localeCompare(a));
  }, [requirements]);

  /** 按发版日期分组（降序：最新发版在前；未填发版日期组置底；组内保持数据顺序） */
  const groups = useMemo<ReleaseGroup[]>(() => {
    const map = new Map<string, Requirement[]>();
    const noneList: Requirement[] = [];
    for (const r of filtered) {
      if (r.releaseDate) {
        const list = map.get(r.releaseDate) ?? [];
        list.push(r);
        map.set(r.releaseDate, list);
      } else {
        noneList.push(r);
      }
    }
    const dated = [...map.entries()]
      .sort((a, b) => b[0].localeCompare(a[0]))
      .map(([date, reqs]) => ({ date, reqs }));
    return noneList.length > 0 ? [...dated, { date: null, reqs: noneList }] : dated;
  }, [filtered]);

  /** 批量面板基于全量选中需求（不受当前筛选影响，防"幽灵选择"） */
  const selectedReqs = useMemo(
    () => requirements.filter((r) => selectedReqIds.has(r.id)),
    [requirements, selectedReqIds],
  );

  /** 设置某轨当前环境（卡片环境 Select 入口；构建/MR 都作用于该环境）：
   *  切换环境时重置该轨「测试通过」标记（新环境尚未测试）。 */
  const handleSetTrackEnv = (reqId: string, track: Track, env: BuildEnv | null) => {
    const req = requirements.find((r) => r.id === reqId);
    if (!req) return;
    const patch: Partial<Requirement> =
      track === 'weizan'
        ? { envWeizan: env, testPassWeizan: false }
        : { envStar: env, testPassStar: false };
    update(reqId, patch);
    if (env == null) message.info(`【${req.name}】${TRACK_LABELS[track]}轨已重置为未开始`);
    else message.success(`【${req.name}】${TRACK_LABELS[track]}轨 → ${env}`);
  };

  /** 切换某轨「测试通过」手动标记 */
  const handleToggleTestPass = (reqId: string, track: Track, pass: boolean) => {
    update(reqId, track === 'weizan' ? { testPassWeizan: pass } : { testPassStar: pass });
  };

  /** 移除某轨（卡片 X）：该需求不走此轨发布，卡片上可「+ xx轨」恢复 */
  const handleRemoveTrack = (reqId: string, track: Track) => {
    update(
      reqId,
      track === 'weizan'
        ? { envWeizan: undefined, testPassWeizan: false }
        : { envStar: undefined, testPassStar: false },
    );
    message.info(`已移除${TRACK_LABELS[track]}轨，可在卡片上重新添加`);
  };

  /**
   * 某轨构建（卡片）：作用于该轨当前环境 × 该需求**参与构建**的项目。
   * 项目配置「不参与构建」（excludeFromBuild）继续生效——构建跳过这些项目，
   * 仅「提交 MR」不受该配置影响（见 handleTrackMr）。
   */
  const handleTrackBuild = async (req: Requirement, track: Track) => {
    if (!getCsrfToken()) {
      message.warning('未登录运维平台，请先登录后再构建');
      return;
    }
    const items = getBuildItems(req, devopsApps.apps, {});
    if (req.items.length === 0) {
      message.warning('该需求未登记项目');
      return;
    }
    const skippedProjects = collectBuildExcludedProjects([req], devopsApps.apps, {});
    if (items.length === 0) {
      message.warning(
        `该需求的项目均配置为「不参与构建」（${skippedProjects.join('、')}），如需构建请到项目配置页关闭开关`,
      );
      return;
    }
    const env = buildPlan.getTarget(req, track);
    // 构建命令按项目取（项目可覆盖某环境的 build_other）
    const results = await Promise.all(
      items.map((it) => startBuildTask(req.name, it.project, env, buildPlan.getBuildOther(it.project, env), [req.id])),
    );
    let okCount = 0;
    const fails: string[] = [];
    let authFailed = false;
    results.forEach((r, i) => {
      const app = items[i].project;
      if (r.ok) okCount += 1;
      else if (r.status === 401 || r.status === 403) authFailed = true;
      else if (r.detail === '已取消') {
        // 用户主动取消，不额外提示
      } else fails.push(`【${app}】${r.detail}`);
    });
    if (authFailed) {
      message.error('登录态已失效，请重新登录运维平台');
      return;
    }
    if (fails.length > 0) {
      message.error(`构建失败：${fails.join('；')}`);
      if (okCount > 0) message.success(`成功触发 ${okCount} 个项目构建`);
      return;
    }
    if (okCount > 0) {
      message.success(
        `【${req.name}】${TRACK_LABELS[track]}轨已触发 ${okCount} 个项目构建（${env}）` +
          (skippedProjects.length > 0
            ? `；已跳过不参与构建的项目：${skippedProjects.join('、')}`
            : ''),
      );
    }
  };

  /**
   * 统一打开 MR 标签页（卡片单轨 / 批量两个入口共用）：
   * 超过阈值先二次确认（确认按钮本身即一次新的用户手势），确认后在同一同步调用栈内全部发起打开。
   * 提示语如实说明"已发起"——锚点方式无法回传是否真的弹出，只提示用户可走 MR 清单兜底。
   * @param urls 待打开链接（须在用户手势的同步调用栈内调用）
   * @param scopeLabel 提示语后缀（如「（微赞 → test）」）
   */
  const openMrTabs = (urls: string[], scopeLabel: string) => {
    if (urls.length === 0) return;
    const run = () => {
      openManyTabs(urls);
      message.success(
        <div>
          <div>
            已发起打开 {urls.length} 个 MR 页面{scopeLabel}
          </div>
          {urls.length > 1 ? (
            <div style={{ fontSize: 12, color: '#888' }}>若浏览器只放行了一个标签页，可到 MR 清单逐条打开</div>
          ) : null}
        </div>,
      );
    };
    if (urls.length > MR_OPEN_CONFIRM_THRESHOLD) {
      modal.confirm({
        title: '确认打开大量标签页？',
        content: `本次将打开 ${urls.length} 个 MR 页面，可能占用较多内存。`,
        okText: '继续打开',
        cancelText: '取消',
        onOk: run,
      });
      return;
    }
    run();
  };

  /**
   * 某轨提交 MR（卡片）：打开该需求**全部项目**到该轨当前环境的 GitLab 预填 MR 链接。
   * MR 不受项目配置「不参与构建」影响——只生成链接、不触发构建，代码都要合。
   */
  const handleTrackMr = (req: Requirement, track: Track) => {
    const env = buildPlan.getTarget(req, track);
    const items = getMrItems(req, {});
    const skipped: string[] = [];
    const urls: string[] = [];
    for (const it of items) {
      const gitUrl = devopsApps.apps.find((a) => a.app === it.project)?.gitUrl;
      if (!gitUrl) {
        skipped.push(`【${it.project}】未配置 Git 仓库地址`);
        continue;
      }
      if (!it.branch) {
        skipped.push(`【${it.project}】未填写开发分支`);
        continue;
      }
      urls.push(buildMergeRequestUrl(gitUrl, it.branch, env));
    }
    openMrTabs(urls, `（${TRACK_LABELS[track]} → ${env}）`);
    if (skipped.length > 0) {
      message.warning(`已跳过：${skipped.join('；')}`);
    }
  };

  /**
   * 卡片勾选/取消（需求级批量选择）：
   * 勾选卡片 = 该需求全部项目直接进入批量范围；
   * 勾选时清空该需求的临时排除（重新勾选 = 恢复全量参与）；取消时同步清空。
   */
  const handleToggleSelect = (reqId: string, checked: boolean) => {
    if (checked) {
      setSelectedReqIds((s) => new Set(s).add(reqId));
    } else {
      setSelectedReqIds((s) => {
        const next = new Set(s);
        next.delete(reqId);
        return next;
      });
    }
    setBatchExcluded((m) => {
      if (!(reqId in m)) return m;
      const next = { ...m };
      delete next[reqId];
      return next;
    });
  };

  /**
   * 批量面板 X 掉某项目（仅本次生效，不回写数据）；
   * 若该需求有效项清零 → 自动取消其卡片勾选并清空排除（用户拍板的联动规则）。
   */
  const handleRemoveItem = (reqId: string, itemId: string) => {
    const req = requirements.find((r) => r.id === reqId);
    if (!req) return;
    setBatchExcluded((m) => {
      const next = { ...m, [reqId]: [...(m[reqId] ?? []), itemId] };
      // 判断移除后该需求是否还有参与批量的项目（用 MR 口径：它是两条链路的超集，
      // 「不参与构建」的项目仍要出 MR，所以不算空）
      const remaining = getMrItems(req, next).length;
      if (remaining === 0) {
        setSelectedReqIds((s) => {
          const sel = new Set(s);
          sel.delete(reqId);
          return sel;
        });
        delete next[reqId];
        message.info('该需求已无参与批量的项目，已自动取消勾选（卡片数据未改动）');
      }
      return next;
    });
  };

  const handleClearSelection = () => {
    setSelectedReqIds(new Set());
    setBatchExcluded({});
  };

  /** 批量 MR：打开全部 GitLab 预填页（超阈值先二次确认，按真实结果如实提示） */
  const handleBatchMr = (targets: MrTarget[], skipped: MrSkipped[]) => {
    openMrTabs(
      targets.map((t) => t.url),
      '',
    );
    if (skipped.length > 0) {
      message.warning(`已跳过 ${skipped.length} 项：${skipped.map((s) => `【${s.project}】${s.reason}`).join('；')}`);
    }
  };

  /**
   * 批量构建：去重后逐个并入全局构建任务队列，汇总提示（reqIds 供小灯/进度回写）。
   * builds 已由 BatchPanel 按项目配置剔除「不参与构建」项目（与 MR 口径不同）。
   */
  const handleBatchBuild = async (builds: BuildTarget[], dupCount: number) => {
    if (!getCsrfToken()) {
      message.warning('未登录运维平台，请先登录后再构建');
      return;
    }
    // 提示用：本次因「不参与构建」被跳过的项目（构建跳过，MR 仍覆盖）
    const skippedByConfig = collectBuildExcludedProjects(selectedReqs, devopsApps.apps, batchExcluded);
    setBatchBuilding(true);
    try {
      // 任务名合并展示来源需求（如"需求A、需求B"），复用任务 store 的轮询/重试/取消
      const results = await Promise.all(
        builds.map((b) => startBuildTask(b.reqNames.join('、'), b.project, b.env, b.buildOther, b.reqIds)),
      );
      let okCount = 0;
      const fails: string[] = [];
      let authFailed = false;
      results.forEach((r, i) => {
        const app = builds[i].project;
        if (r.ok) {
          okCount += 1;
        } else if (r.status === 401 || r.status === 403) {
          authFailed = true;
        } else if (r.detail === '已取消') {
          // 用户主动取消，不额外提示
        } else {
          fails.push(`【${app}】${r.detail}`);
        }
      });
      if (authFailed) {
        message.error('登录态已失效，请重新登录运维平台');
        return;
      }
      if (fails.length > 0) {
        message.error(`构建失败：${fails.join('；')}`);
        if (okCount > 0) message.success(`成功触发 ${okCount} 个项目构建`);
        return;
      }
      if (okCount > 0) {
        message.success(
          `已触发 ${okCount} 个构建${dupCount > 0 ? `（合并去重 ${dupCount} 个）` : ''}` +
            (skippedByConfig.length > 0
              ? `（${skippedByConfig.length} 个项目不参与构建已跳过：${skippedByConfig.join('、')}）`
              : '') +
            '，右侧面板可看进度',
        );
      }
    } finally {
      setBatchBuilding(false);
    }
  };

  const openCreateForm = () => {
    setEditing(null);
    setFormOpen(true);
  };

  const openEditForm = (req: Requirement) => {
    setEditing(req);
    setFormOpen(true);
  };

  const closeForm = () => {
    setFormOpen(false);
    setEditing(null);
  };

  const handleSubmit = (values: RequirementInput) => {
    const isEdit = upsert(editing?.id ?? null, values);
    message.success(isEdit ? '已保存' : '登记成功');
    closeForm();
  };

  const handleDelete = (id: string) => {
    remove(id);
    // 同步清掉批量选择与临时排除/恢复，避免残留
    setSelectedReqIds((s) => {
      const next = new Set(s);
      next.delete(id);
      return next;
    });
    setBatchExcluded((m) => {
      if (!(id in m)) return m;
      const next = { ...m };
      delete next[id];
      return next;
    });
    message.success('已删除');
  };

  const handleExportAll = () => {
    if (requirements.length === 0) {
      message.info('暂无数据可导出');
      return;
    }
    exportAll(requirements);
    message.success('已导出全部数据');
  };

  /**
   * 一键迁移旧数据：先自动下载一份原始数据备份，再把浏览器中残留的旧格式记录**就地转换**为当前格式。
   * 迁移是「按 id 原地替换」，不走导出/导入文件往返——因此不会出现"数据均已存在、无需导入"。
   */
  const handleMigrateLegacy = () => {
    if (!legacyDataDetected) {
      message.info('未检测到旧版数据，无需迁移');
      return;
    }
    modal.confirm({
      title: '一键迁移旧数据',
      content:
        '将先自动下载一份原始数据备份文件，然后把浏览器中的旧版格式记录就地转换为当前格式（按 id 原地替换，不新增、不删除其他数据）。',
      okText: '开始迁移',
      cancelText: '取消',
      onOk: () => {
        const backedUp = exportLegacyRaw();
        const { migrated, failed } = migrateLegacy();
        if (migrated > 0) {
          message.success(`已迁移 ${migrated} 条旧版数据${backedUp ? '，原始数据已下载备份' : ''}`);
        } else if (backedUp) {
          message.warning('未迁移任何数据（原始数据已下载备份，可人工核对）');
        }
        if (failed > 0) {
          message.warning(`${failed} 条记录格式无法识别，已保持原样未改动`);
        }
      },
    });
  };

  const handleExportAndClean = () => {
    const targets = findOlderThanOneMonth(requirements);
    if (targets.length === 0) {
      message.info('无可清理数据');
      return;
    }
    modal.confirm({
      title: '导出并清理一个月前数据',
      content: `将先导出 ${targets.length} 条数据到本地文件，再从浏览器缓存中删除，删除后不可恢复（请保留好导出文件）。`,
      okText: '导出并删除',
      cancelText: '取消',
      okButtonProps: { danger: true },
      onOk: () => {
        exportArchive(targets);
        removeMany(new Set(targets.map((r) => r.id)));
        message.success(`已导出并清理 ${targets.length} 条数据`);
      },
    });
  };

  const handleImportFile = async (file: File) => {
    try {
      const { requirements: imported, invalidCount } = parseImportFile(await file.text());
      if (imported.length === 0) {
        message.warning(
          invalidCount > 0 ? `没有可导入的数据（${invalidCount} 条格式非法）` : '文件中没有数据',
        );
        return;
      }
      const existingIds = new Set(requirements.map((r) => r.id));
      const freshCount = imported.filter((r) => !existingIds.has(r.id)).length;
      if (freshCount === 0) {
        message.info(`${imported.length} 条数据均已存在，无需导入`);
        return;
      }
      modal.confirm({
        title: '确认导入',
        content:
          `共解析出 ${imported.length} 条有效数据` +
          (imported.length > freshCount ? `，其中 ${imported.length - freshCount} 条与现有数据重复将跳过` : '') +
          (invalidCount > 0 ? `，${invalidCount} 条格式非法被丢弃` : '') +
          `。实际导入 ${freshCount} 条。`,
        okText: '导入',
        cancelText: '取消',
        onOk: () => {
          const fresh = merge(imported);
          message.success(`已导入 ${fresh.length} 条数据`);
        },
      });
    } catch (e) {
      message.error(`导入失败：${(e as Error).message}`);
    }
  };

  /**
   * 上传到云端：把当前需求整份覆盖写入**当前账号**（构建用的邮箱）的云端空间。
   * 本地数据不受影响，也只影响该账号的云端数据，其他账号互不影响。
   */
  const handleUploadCloud = () => {
    if (!cloudReady) {
      message.warning(CLOUD_UNAVAILABLE_HINT);
      return;
    }
    if (requirements.length === 0) {
      message.info('暂无数据可上传');
      return;
    }
    modal.confirm({
      title: '上传到云端',
      content:
        `将把当前 ${requirements.length} 条需求整份上传到账号 ${cloudAccount.email ?? ''} 的云端空间，` +
        '覆盖该账号已有数据（本地数据不受影响，其他账号的数据不受影响）。',
      okText: '上传',
      cancelText: '取消',
      onOk: async () => {
        try {
          const doc = await pushToCloud();
          message.success(`已上传 ${doc.requirements.length} 条需求到云端`);
        } catch (e) {
          // 401：身份在会话中途失效 → 重新识别账号，按钮随之禁用
          if (isCloudAuthError(e)) cloudAccount.refresh();
          message.error(`上传失败：${(e as Error).message}`);
        }
      },
    });
  };

  /**
   * 从云端获取：拉取**当前账号**的服务端数据并整份覆盖本地。
   * 覆盖不可恢复，确认框内提示先导出备份。
   */
  const handleFetchCloud = async () => {
    if (!cloudReady) {
      message.warning(CLOUD_UNAVAILABLE_HINT);
      return;
    }
    try {
      const doc = await pullFromCloud();
      if (doc.requirements.length === 0) {
        message.info('云端暂无数据（可先用「上传到云端」建立备份）');
        return;
      }
      const when = doc.updatedAt ? dayjs(doc.updatedAt).format('YYYY-MM-DD HH:mm:ss') : '时间未知';
      modal.confirm({
        title: '从云端获取数据',
        content:
          `账号 ${doc.owner ?? cloudAccount.email ?? ''} 的云端共 ${doc.requirements.length} 条需求` +
          `（最后保存于 ${when}${doc.updatedBy ? `，操作人 ${doc.updatedBy}` : ''}）。` +
          `将用云端数据覆盖当前浏览器的 ${requirements.length} 条数据，覆盖后不可恢复，建议先「导出数据」备份。`,
        okText: '覆盖本地',
        cancelText: '取消',
        okButtonProps: { danger: true },
        onOk: () => {
          replaceAll(doc.requirements);
          message.success(`已从云端恢复 ${doc.requirements.length} 条需求`);
        },
      });
    } catch (e) {
      if (isCloudAuthError(e)) cloudAccount.refresh();
      message.error(`获取云端数据失败：${(e as Error).message}`);
    }
  };

  /** 空态（requirements 全空 vs 筛选无匹配） */
  const emptyView = (
    <Empty
      description={
        requirements.length === 0
          ? '暂无需求，点击右上角「登记需求」开始'
          : '当前筛选无匹配需求'
      }
      style={{ padding: '48px 0' }}
    />
  );

  return (
    <div style={{ display: 'flex', gap: 16, alignItems: 'flex-start' }}>
      {/* 左：主内容卡片（随内容区整体滚动） */}
      <Card style={{ flex: 1, minWidth: 0 }}>
        {/* 旧版数据提示：仅指引闭环，不自动改动数据；关闭后不再打扰 */}
        {legacyDataDetected && !legacyNoticeClosed ? (
          <Alert
            type="warning"
            showIcon
            closable
            onClose={() => setLegacyNoticeClosed(true)}
            message="检测到旧版格式的需求数据"
            description="点工具栏的「一键迁移旧数据」即可：它会先自动下载一份原始数据备份，再把旧格式记录就地转换为当前格式。"
            style={{ marginBottom: 16 }}
            data-testid="legacy-data-alert"
          />
        ) : null}

        {/* 云端同步提示：数据按「构建用的邮箱」隔离，未识别到账号时禁用相关入口 */}
        {cloudAccount.status === 'unavailable' ? (
          <Alert
            type="warning"
            showIcon
            message="云端同步不可用：未识别到账号"
            description={`${CLOUD_UNAVAILABLE_HINT}${cloudAccount.reason ? `（${cloudAccount.reason}）` : ''}`}
            style={{ marginBottom: 16 }}
            data-testid="cloud-account-alert"
          />
        ) : null}

        {/* 标题行：登记/导入导出/构建任务 */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'flex-end',
            alignItems: 'center',
            marginBottom: 16,
            flexWrap: 'wrap',
            gap: 8,
          }}
        >
          <Space>
            <Button type="primary" icon={<PlusOutlined />} onClick={openCreateForm} data-guide="requirement-create">
              登记需求
            </Button>
            <Upload
              accept=".json,application/json"
              showUploadList={false}
              beforeUpload={(file) => {
                void handleImportFile(file);
                return false;
              }}
            >
              <Button icon={<ImportOutlined />} data-testid="import-data-button">
                导入数据
              </Button>
            </Upload>
            <Button
              onClick={handleMigrateLegacy}
              disabled={!legacyDataDetected}
              data-testid="migrate-legacy-data-button"
            >
              一键迁移旧数据
            </Button>
            <Button onClick={handleExportAll} data-guide="requirement-export">导出数据</Button>
            <Tooltip title={cloudReady ? '' : CLOUD_UNAVAILABLE_HINT}>
              <span>
                <Button
                  icon={<CloudUploadOutlined />}
                  onClick={handleUploadCloud}
                  disabled={!cloudReady}
                  data-testid="upload-cloud-button"
                >
                  上传到云端
                </Button>
              </span>
            </Tooltip>
            <Tooltip title={cloudReady ? '' : CLOUD_UNAVAILABLE_HINT}>
              <span>
                <Button
                  icon={<CloudDownloadOutlined />}
                  onClick={handleFetchCloud}
                  disabled={!cloudReady}
                  data-testid="fetch-cloud-button"
                  data-guide="cloud-download"
                >
                  从云端获取
                </Button>
              </span>
            </Tooltip>
            <Button onClick={handleExportAndClean}>导出并清理一月前数据</Button>
            <Badge count={activeCount} size="small" offset={[-2, 2]}>
              <Button
                icon={<ToolOutlined />}
                onClick={() => setBuildPanelOpen((v) => !v)}
                data-testid="build-tasks-open-button"
                data-guide="build-tasks"
              >
                构建任务
              </Button>
            </Badge>
          </Space>
        </div>

        {/* 工具行：双轨环境统计（点击筛选）+ 显示已发布/统计项目 */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'flex-start',
            gap: 16,
            marginBottom: 16,
            flexWrap: 'wrap',
          }}
        >
          <StatsBar
            requirements={requirements}
            activeEnv={filter.currentEnv ?? null}
            onToggleEnv={(env) =>
              setFilter((f) => ({ ...f, currentEnv: f.currentEnv === env ? null : env }))
            }
          />
          <Space size="middle">
            <Space size="small">
              <span style={{ fontSize: 12, color: '#666' }}>显示已发布</span>
              <Switch
                size="small"
                checked={showPublished}
                onChange={handleToggleShowPublished}
                data-testid="show-published-switch"
              />
            </Space>
            <Button
              type="text"
              icon={<BarChartOutlined />}
              onClick={() => setStatsOpen(true)}
              style={{ flexShrink: 0 }}
            >
              统计项目
            </Button>
          </Space>
        </div>

        <FilterBar
          value={filter}
          onChange={setFilter}
          envOptions={ALL_ENVS}
          dateOptions={dateOptions}
          apps={devopsApps.apps}
        />

        {/* 列表区：随内容区整体滚动（批量面板吸顶由其自身 sticky 实现） */}
        <div style={{ paddingRight: 4 }}>
          {/* 批量操作区：选中需求 > 0 时显示 */}
          <BatchPanel
            reqs={selectedReqs}
            apps={devopsApps.apps}
            buildPlan={buildPlan}
            excluded={batchExcluded}
            onRemoveItem={handleRemoveItem}
            onClearSelection={handleClearSelection}
            onBatchMr={handleBatchMr}
            onBatchBuild={handleBatchBuild}
            batchBuilding={batchBuilding}
          />

          {groups.length === 0
            ? emptyView
            : groups.map((g) => (
                <div
                  key={g.date ?? '__none__'}
                  style={{
                    background: '#fafafa',
                    border: '1px solid #f0f0f0',
                    borderRadius: 10,
                    padding: 12,
                    marginBottom: 16,
                  }}
                  data-testid={`release-group-${g.date ?? 'none'}`}
                >
                  {/* 框头：发版日期 + 计数（未填组弱化） */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
                    <Typography.Text strong style={{ fontSize: 13 }}>
                      {g.date ?? '未填发版日期'}
                    </Typography.Text>
                    <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                      {g.reqs.length} 条
                    </Typography.Text>
                    {g.date == null && (
                      <Typography.Text type="secondary" style={{ fontSize: 11 }}>
                        （建议补填，便于归档整理）
                      </Typography.Text>
                    )}
                  </div>
                  <RequirementCardGrid
                    data={g.reqs}
                    selectedReqIds={selectedReqIds}
                    tasks={tasks}
                    onToggleSelect={handleToggleSelect}
                    onEdit={openEditForm}
                    onDelete={handleDelete}
                    onChangeReleaseDate={(id, releaseDate) => update(id, { releaseDate })}
                    onSetTrackEnv={handleSetTrackEnv}
                    onToggleTestPass={handleToggleTestPass}
                    onTrackBuild={(req, track) => void handleTrackBuild(req, track)}
                    onTrackMr={handleTrackMr}
                    onRemoveTrack={handleRemoveTrack}
                    onOpenBuildPanel={() => setBuildPanelOpen(true)}
                  />
                </div>
              ))}
        </div>

        <RequirementForm
          open={formOpen}
          editing={editing}
          apps={devopsApps.apps}
          onCancel={closeForm}
          onSubmit={handleSubmit}
        />

        <ProjectStatsModal
          open={statsOpen}
          requirements={filtered}
          onClose={() => setStatsOpen(false)}
        />
      </Card>

      {/* 右：常驻构建面板（与视口等高的固定列，内部各自滚动） */}
      <BuildPanel open={buildPanelOpen} onToggle={() => setBuildPanelOpen((v) => !v)} />
    </div>
  );
}
