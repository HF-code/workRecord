import { useEffect, useRef, useState } from 'react';
import type { Requirement, RequirementInput, Track } from '../types';
import type { DevopsApp } from '../config/devopsApps';
import { resolveBuildOther } from '../config/devopsApps';
import type { BranchConfig } from '../config/branches';
import { DEFAULT_BRANCHES } from '../config/branches';
import { fetchCurrentEmail, type BuildEnv } from '../build';
import { trackBuildEnv } from '../config/track';
import { migrateLegacyList } from '../utils/legacyImport';
import {
  fetchCloudRequirements,
  isCloudAuthError,
  uploadCloudRequirements,
  type CloudRequirementDoc,
} from '../api/cloudSync';
import {
  loadAutoSyncCloud,
  loadBranches,
  loadDevopsApps,
  loadDevopsSyncedAt,
  loadRequirements,
  saveBranches,
  saveCloudSyncedAt,
  saveDevopsApps,
  saveDevopsSyncedAt,
  saveRequirements,
} from '../storage';

/** 自动同步云端的防抖间隔（毫秒）：连续编辑只在停手后上传一次 */
const AUTO_SYNC_DEBOUNCE_MS = 1000;

/** 生成 UUID，兼容不支持 crypto.randomUUID 的环境（如 file:// 或非安全上下文） */
function genId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

/**
 * 需求数据读写（唯一数据源）。
 * 内存与 localStorage 中只存在 types.ts 定义的唯一格式——不在此做任何旧格式兼容，
 * 旧数据统一经「导入数据」由 utils/legacyImport.ts 转换后进入。
 */
export function useRequirements() {
  const [requirements, setRequirements] = useState<Requirement[]>(() => loadRequirements());
  /** 首轮 useEffect 只落本地、不上传：避免刚打开页面就用本地空数据覆盖云端 */
  const firstRenderRef = useRef(true);
  /** 自动同步防抖定时器句柄 */
  const syncTimerRef = useRef<number | null>(null);
  /** 身份不可用后本次会话停止自动同步，避免每次编辑都发一次必失败的请求 */
  const cloudBlockedRef = useRef(false);

  useEffect(() => {
    saveRequirements(requirements);
    if (firstRenderRef.current) {
      firstRenderRef.current = false;
      return;
    }
    // 开关关闭时只落本地；手动「上传到云端」不受开关限制
    if (!loadAutoSyncCloud()) return;
    // 已确认身份不可用：云端数据按账号隔离，没有账号就不写
    if (cloudBlockedRef.current) return;
    if (syncTimerRef.current !== null) window.clearTimeout(syncTimerRef.current);
    syncTimerRef.current = window.setTimeout(() => {
      syncTimerRef.current = null;
      // 自动同步失败不打扰编辑流程，仅 console 告警，用户可手动重试
      void (async () => {
        try {
          // 账号 = 构建用的邮箱；取不到邮箱说明未登录运维平台，直接跳过上传
          await fetchCurrentEmail();
        } catch (err) {
          cloudBlockedRef.current = true;
          console.warn('[cloud-sync] 未识别到账号，已跳过自动同步：', (err as Error).message);
          return;
        }
        try {
          const doc = await uploadCloudRequirements(requirements);
          if (doc.updatedAt) saveCloudSyncedAt(doc.updatedAt);
        } catch (err) {
          // 401：身份在会话中途失效（cookie 过期）→ 本次会话不再自动重试
          if (isCloudAuthError(err)) cloudBlockedRef.current = true;
          console.warn('[cloud-sync] 自动同步失败：', (err as Error).message);
        }
      })();
    }, AUTO_SYNC_DEBOUNCE_MS);
  }, [requirements]);

  // 组件卸载时清掉未执行的定时器，避免对已卸载页面发起请求
  useEffect(
    () => () => {
      if (syncTimerRef.current !== null) window.clearTimeout(syncTimerRef.current);
    },
    [],
  );

  const update = (id: string, patch: Partial<Requirement>) => {
    setRequirements((list) =>
      list.map((r) => (r.id === id ? { ...r, ...patch, updatedAt: new Date().toISOString() } : r)),
    );
  };

  /** 新增或保存编辑，返回是否为编辑 */
  const upsert = (editingId: string | null, values: RequirementInput): boolean => {
    const items = values.items.map((it) => ({
      id: it.id ?? genId(),
      project: it.project,
      branch: it.branch,
    }));
    if (editingId) {
      update(editingId, { ...values, items });
      return true;
    }
    const now = new Date().toISOString();
    setRequirements((list) => [
      // 新需求默认双轨可见（未开始态），用户可在卡片上 X 掉不参与的轨
      {
        id: genId(),
        ...values,
        items,
        envWeizan: null,
        envStar: null,
        createdAt: now,
        updatedAt: now,
      },
      ...list,
    ]);
    return false;
  };

  const remove = (id: string) => {
    setRequirements((list) => list.filter((r) => r.id !== id));
  };

  const removeMany = (ids: Set<string>) => {
    setRequirements((list) => list.filter((r) => !ids.has(r.id)));
  };

  /**
   * 一键迁移：把库中残留的旧格式记录**就地替换**为当前格式（按 id 原地转换，不新增、不丢数据）。
   * 转换规则见 utils/legacyImport.ts；原始数据由调用方在迁移前自行备份。
   * @returns 迁移成功条数与无法识别（保持原样）条数
   */
  const migrateLegacy = (): { migrated: number; failed: number } => {
    const { list, migrated, failed } = migrateLegacyList(requirements, new Date().toISOString());
    if (migrated > 0) setRequirements(list);
    return { migrated, failed };
  };

  /** 按 id 去重合并导入数据，返回实际新增的条目 */
  const merge = (imported: Requirement[]): Requirement[] => {
    const existingIds = new Set(requirements.map((r) => r.id));
    const fresh = imported.filter((r) => !existingIds.has(r.id));
    if (fresh.length > 0) {
      setRequirements((list) => {
        const ids = new Set(list.map((r) => r.id));
        return [...imported.filter((r) => !ids.has(r.id)), ...list];
      });
    }
    return fresh;
  };

  /** 立即整份上传到当前账号的云端（手动「上传到云端」入口），返回服务端写入后的文档 */
  const pushToCloud = async (): Promise<CloudRequirementDoc> => {
    const doc = await uploadCloudRequirements(requirements);
    // 手动上传成功说明身份可用 → 解除本次会话的自动同步封锁
    cloudBlockedRef.current = false;
    if (doc.updatedAt) saveCloudSyncedAt(doc.updatedAt);
    return doc;
  };

  /** 拉取云端数据（不改动本地；是否覆盖由调用方二次确认后执行 replaceAll） */
  const pullFromCloud = (): Promise<CloudRequirementDoc> => fetchCloudRequirements();

  /** 用给定列表整份替换本地（「从云端获取」覆盖本地时使用） */
  const replaceAll = (list: Requirement[]) => {
    setRequirements(list);
  };

  return {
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
  };
}

export function useDevopsApps() {
  const [apps, setApps] = useState<DevopsApp[]>(() => loadDevopsApps());
  const [syncedAt, setSyncedAt] = useState<string | null>(() => loadDevopsSyncedAt());

  useEffect(() => {
    saveDevopsApps(apps);
  }, [apps]);

  /** 新增项目，app 名重复返回 false */
  const add = (app: DevopsApp): boolean => {
    if (apps.some((a) => a.app === app.app)) return false;
    setApps((list) => [...list, app]);
    return true;
  };

  const remove = (appName: string) => {
    setApps((list) => list.filter((a) => a.app !== appName));
  };

  const update = (appName: string, patch: Partial<DevopsApp>) => {
    setApps((list) => list.map((a) => (a.app === appName ? { ...a, ...patch } : a)));
  };

  /**
   * 同步合并：按 app 去重——远端新应用追加；两端都有保留本地 gitUrl、刷新 alias/group；
   * 本地有而远端无的保留（可能是手动新增）。返回新增数量。
   * 注意：用户私有字段（gitUrl / aliases / buildOtherOverrides / excludeFromBuild）
   * 不在同步覆盖范围——展开 local 后仅覆盖 alias/group 两字段，私有配置同步后不丢。
   */
  const mergeSynced = (remote: DevopsApp[]): number => {
    const existing = new Map(apps.map((a) => [a.app, a]));
    const fresh = remote.filter((a) => !existing.has(a.app));
    setApps([
      ...apps.map((local) => {
        const r = remote.find((a) => a.app === local.app);
        return r ? { ...local, alias: r.alias, group: r.group } : local;
      }),
      ...fresh,
    ]);
    const now = new Date().toISOString();
    setSyncedAt(now);
    saveDevopsSyncedAt(now);
    return fresh.length;
  };

  return { apps, syncedAt, add, remove, update, mergeSynced };
}

export function useBranches() {
  const [branches, setBranches] = useState<BranchConfig[]>(() => loadBranches());

  useEffect(() => {
    saveBranches(branches);
  }, [branches]);

  /** 保存整个分支列表（用于配置页的增删改与排序） */
  const save = (list: BranchConfig[]) => {
    setBranches(list);
  };

  /** 恢复默认数据（真正重置为 DEFAULT_BRANCHES，而非重读 localStorage 旧值） */
  const reset = () => {
    setBranches(DEFAULT_BRANCHES);
  };

  return { branches, save, reset };
}

/** 构建计划：按轨取构建与 MR 作用的环境（= 该轨当前环境，未开始回退首环境） */
export function useBuildPlan() {
  // 取分支配置 + 项目配置，用于把「项目 + 环境」映射为「构建命令」（build_other）
  const { branches } = useBranches();
  const { apps } = useDevopsApps();

  /** 取某需求某轨构建/MR 作用的环境 */
  const getTarget = (req: Requirement, track: Track): BuildEnv => trackBuildEnv(req, track);

  /**
   * 取某项目某环境对应的构建命令（运维平台 build_other 字段）。
   * 优先级：项目 buildOtherOverrides[env] → 分支配置 buildOther → 环境标识本身。
   */
  const getBuildOther = (project: string, env: BuildEnv): string =>
    resolveBuildOther(project, env, branches, apps);

  return { getTarget, getBuildOther };
}
