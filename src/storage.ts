import type { Requirement } from './types';
import { DEFAULT_DEVOPS_APPS, DEVOPS_GROUPS, type DevopsApp } from './config/devopsApps';
import { DEFAULT_BRANCHES, type BranchConfig } from './config/branches';
import { normalizePollInterval } from './config/buildConfig';

/* ---------- localStorage 存储键定义（按业务数据分类） ---------- */

/** 需求列表：Requirement[]（types.ts 定义的唯一格式；旧格式只在导入边界转换，不在此兼容） */
const REQ_KEY = 'work-tracker:requirements:v1';
/** 运维平台应用配置：DevopsApp[]，项目名/别名/分组/gitUrl/是否参与构建，缺失时回退 DEFAULT_DEVOPS_APPS */
const DEVOPS_APPS_KEY = 'work-tracker:devops-apps:v1';
/** 运维平台应用最近一次同步成功时间：ISO 字符串（非 JSON），从未同步时为 null */
const DEVOPS_SYNCED_AT_KEY = 'work-tracker:devops-apps:synced-at';
/** 构建分支配置：BranchConfig[]，可选目标分支清单，缺失时回退 DEFAULT_BRANCHES */
const BRANCHES_KEY = 'work-tracker:branches:v1';
/** 构建状态轮询间隔（秒）：纯数字字符串，非法值由 normalizePollInterval 归一化 */
const BUILD_POLL_INTERVAL_KEY = 'work-tracker:build-poll-interval:v1';

function loadJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function saveJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // 存储失败（如容量满）静默处理，不阻塞界面
  }
}

export function loadRequirements(): Requirement[] {
  return loadJson<Requirement[]>(REQ_KEY, []);
}

/**
 * 读取需求数据的**原始字符串**（不做任何解析与转换）。
 * 供「导出旧数据」使用：原样搬运，即使内容已损坏也能完整取回。
 * @returns 未存储时返回 null
 */
export function loadRequirementsRaw(): string | null {
  try {
    return localStorage.getItem(REQ_KEY);
  } catch {
    return null;
  }
}

export function saveRequirements(list: Requirement[]): void {
  saveJson(REQ_KEY, list);
}

/** 读取运维平台应用配置，无本地存储时回退配置文件默认数据 */
export function loadDevopsApps(): DevopsApp[] {
  return loadJson<DevopsApp[]>(DEVOPS_APPS_KEY, DEFAULT_DEVOPS_APPS);
}

export function saveDevopsApps(list: DevopsApp[]): void {
  saveJson(DEVOPS_APPS_KEY, list);
}

/** 最近一次同步成功时间（ISO 字符串），从未同步返回 null */
export function loadDevopsSyncedAt(): string | null {
  return localStorage.getItem(DEVOPS_SYNCED_AT_KEY);
}

export function saveDevopsSyncedAt(iso: string): void {
  try {
    localStorage.setItem(DEVOPS_SYNCED_AT_KEY, iso);
  } catch {
    // 静默处理
  }
}

/** 读取构建分支配置，无本地存储时回退配置文件默认数据 */
export function loadBranches(): BranchConfig[] {
  return loadJson<BranchConfig[]>(BRANCHES_KEY, DEFAULT_BRANCHES);
}

export function saveBranches(list: BranchConfig[]): void {
  saveJson(BRANCHES_KEY, list);
}

/** 读取构建轮询间隔（秒），缺失或非法时回退默认配置 */
export function loadBuildPollInterval(): number {
  const raw = localStorage.getItem(BUILD_POLL_INTERVAL_KEY);
  return normalizePollInterval(raw ? Number(raw) : NaN);
}

export function saveBuildPollInterval(seconds: number): void {
  try {
    localStorage.setItem(BUILD_POLL_INTERVAL_KEY, String(normalizePollInterval(seconds)));
  } catch {
    // 静默处理
  }
}

/* ---------- 失败时是否自动轮询构建（开关） ---------- */
const AUTO_BUILD_ON_FAIL_KEY = 'work-tracker:auto-build-on-fail:v1';

/** 默认开启：构建失败且为「上一任务尚未完成」时自动轮询重试 */
export function loadAutoBuildOnFail(): boolean {
  const raw = localStorage.getItem(AUTO_BUILD_ON_FAIL_KEY);
  if (raw === null) return true;
  return raw === '1' || raw === 'true';
}

export function saveAutoBuildOnFail(on: boolean): void {
  try {
    localStorage.setItem(AUTO_BUILD_ON_FAIL_KEY, on ? '1' : '0');
  } catch {
    // 静默处理
  }
}

/* ---------- 需求数据自动同步云端（开关，默认开启） ---------- */
const AUTO_SYNC_CLOUD_KEY = 'work-tracker:auto-sync-cloud:v1';
/** 最近一次成功同步到云端的时间（ISO 字符串） */
const CLOUD_SYNCED_AT_KEY = 'work-tracker:requirements:cloud-synced-at';

/** 默认开启：需求的增删改在本地落盘后，自动整份上传到服务端（data/requirements.json） */
export function loadAutoSyncCloud(): boolean {
  const raw = localStorage.getItem(AUTO_SYNC_CLOUD_KEY);
  if (raw === null) return true;
  return raw === '1' || raw === 'true';
}

export function saveAutoSyncCloud(on: boolean): void {
  try {
    localStorage.setItem(AUTO_SYNC_CLOUD_KEY, on ? '1' : '0');
  } catch {
    // 静默处理
  }
}

/** 最近一次云端同步成功时间（ISO 字符串），从未同步返回 null */
export function loadCloudSyncedAt(): string | null {
  return localStorage.getItem(CLOUD_SYNCED_AT_KEY);
}

export function saveCloudSyncedAt(iso: string): void {
  try {
    localStorage.setItem(CLOUD_SYNCED_AT_KEY, iso);
  } catch {
    // 静默处理
  }
}

/* ---------- 需求列表是否显示已发布（开关，按本地记忆，默认开启） ---------- */
const SHOW_PUBLISHED_KEY = 'work-tracker:show-published:v1';

/** 默认开启：不显示已发布时列表过滤掉整体派生状态为「已发布」的需求 */
export function loadShowPublished(): boolean {
  const raw = localStorage.getItem(SHOW_PUBLISHED_KEY);
  if (raw === null) return true;
  return raw === '1' || raw === 'true';
}

export function saveShowPublished(on: boolean): void {
  try {
    localStorage.setItem(SHOW_PUBLISHED_KEY, on ? '1' : '0');
  } catch {
    // 静默处理
  }
}

/* ---------- 配置整体导出/导入（系统配置页用；不含需求业务数据，需求走首页导入导出） ---------- */

/** 配置导出载荷版本（与需求导出 EXPORT_VERSION=2 区分，防止两个文件互相误导入） */
export const SETTINGS_BUNDLE_VERSION = 1;

/** 配置整体打包结构：分支配置 / 项目配置 / 同步时间 / 轮询间隔 / 失败自动构建开关 / 自动同步云端开关 */
export interface SettingsBundle {
  version: typeof SETTINGS_BUNDLE_VERSION;
  exportedAt: string;
  branches: BranchConfig[];
  devopsApps: DevopsApp[];
  devopsSyncedAt: string | null;
  buildPollInterval: number;
  autoBuildOnFail: boolean;
  autoSyncCloud: boolean;
}

/** 汇总当前全部配置为可导出结构 */
export function loadSettingsBundle(): SettingsBundle {
  return {
    version: SETTINGS_BUNDLE_VERSION,
    exportedAt: new Date().toISOString(),
    branches: loadBranches(),
    devopsApps: loadDevopsApps(),
    devopsSyncedAt: loadDevopsSyncedAt(),
    buildPollInterval: loadBuildPollInterval(),
    autoBuildOnFail: loadAutoBuildOnFail(),
    autoSyncCloud: loadAutoSyncCloud(),
  };
}

/**
 * 校验并写入导入的配置包（逐键落 localStorage，调用方负责导入后刷新页面）。
 * 宽松策略：某字段缺失/非法时该项保持现状不覆盖，其余正常导入；
 * 仅当载荷完全无法识别（非对象 / version 不符 / 无任何可识别字段）时抛错。
 * @throws Error 文案可直接展示给用户
 */
export function applySettingsBundle(raw: unknown): void {
  if (!raw || typeof raw !== 'object') {
    throw new Error('文件内容不是有效的配置包');
  }
  const bundle = raw as Partial<SettingsBundle>;
  if (bundle.version !== SETTINGS_BUNDLE_VERSION) {
    throw new Error('文件不是系统配置导出包（version 不符），请确认未与「需求数据」导出文件混淆');
  }

  // 已写入标志：任一字段成功识别即视为有效导入
  let applied = false;

  // 分支配置：数组且至少 1 项合法（value 非空字符串）才覆盖，防止空配置让系统无可用分支
  if (Array.isArray(bundle.branches)) {
    const list = bundle.branches.filter(
      (b): b is BranchConfig =>
        !!b && typeof b === 'object' && typeof (b as BranchConfig).value === 'string' &&
        (b as BranchConfig).value.trim() !== '',
    );
    if (list.length > 0) {
      saveBranches(list);
      applied = true;
    }
  }

  // 项目配置：数组，过滤 app 非空的项，group 非法回退 JenkinsFrontweb、alias 缺省空串
  if (Array.isArray(bundle.devopsApps)) {
    const list = bundle.devopsApps
      .filter(
        (a): a is DevopsApp =>
          !!a && typeof a === 'object' && typeof (a as DevopsApp).app === 'string' &&
          (a as DevopsApp).app.trim() !== '',
      )
      .map((a) => ({
        ...a,
        app: a.app.trim(),
        alias: typeof a.alias === 'string' ? a.alias : '',
        group: DEVOPS_GROUPS.includes(a.group) ? a.group : 'JenkinsFrontweb',
      }));
    saveDevopsApps(list);
    applied = true;
  }

  // 同步时间：仅接受字符串，null/缺失保持现状
  if (typeof bundle.devopsSyncedAt === 'string' && bundle.devopsSyncedAt) {
    saveDevopsSyncedAt(bundle.devopsSyncedAt);
  }

  // 轮询间隔：数字才覆盖（save 内部归一化到合法范围）
  if (typeof bundle.buildPollInterval === 'number' && Number.isFinite(bundle.buildPollInterval)) {
    saveBuildPollInterval(bundle.buildPollInterval);
    applied = true;
  }

  // 失败自动构建开关：布尔才覆盖
  if (typeof bundle.autoBuildOnFail === 'boolean') {
    saveAutoBuildOnFail(bundle.autoBuildOnFail);
    applied = true;
  }

  // 自动同步云端开关：布尔才覆盖（老配置包无此字段时保持现状）
  if (typeof bundle.autoSyncCloud === 'boolean') {
    saveAutoSyncCloud(bundle.autoSyncCloud);
    applied = true;
  }

  if (!applied) {
    throw new Error('配置包中无可识别的配置内容');
  }
}
