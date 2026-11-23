/**
 * 需求数据云端同步 API（同源 /api/requirements，**按账号隔离**）。
 *
 * 账号 = 「构建用的邮箱」（devops 当前登录用户 email，与构建/制品查询用的是同一个）。
 * 服务端按账号落盘到运行包 `data/requirements/<email>.json`，账号之间互不可见、互不覆盖；
 * 未识别到身份时接口返回 401，前端据此禁用「上传到云端 / 从云端获取 / 自动同步」。
 *
 * 约定：接口是**整份覆盖**语义，不做增量与冲突合并；调用方负责在覆盖前做二次确认。
 */
import type { Requirement } from '../types';

/** 云端需求文档（GET/PUT 返回结构） */
export interface CloudRequirementDoc {
  /** 所属账号（构建用的邮箱）；未识别到身份为 null */
  owner: string | null;
  requirements: Requirement[];
  /** 最近一次写入时间（ISO 字符串）；从未写入为 null */
  updatedAt: string | null;
  /** 最近一次写入者（= owner）；从未写入为 null */
  updatedBy: string | null;
}

/** 云端同步错误：带 HTTP 状态码，便于区分「身份不可用（401）」与其它失败 */
export class CloudSyncError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'CloudSyncError';
    this.status = status;
  }
}

/** 是否为身份不可用（401）：调用方应禁用云端功能并提示登录运维平台 */
export function isCloudAuthError(err: unknown): boolean {
  return err instanceof CloudSyncError && err.status === 401;
}

const API = '/api/requirements';

/** 从响应中提取可展示的错误文案（优先服务端 detail 字段） */
async function readError(res: Response): Promise<string> {
  try {
    const data = (await res.json()) as { detail?: unknown };
    if (data && typeof data.detail === 'string' && data.detail) return data.detail;
  } catch {
    // 响应体非 JSON，走兜底文案
  }
  return `HTTP ${res.status}`;
}

/** 统一发起请求：网络异常与 HTTP 非 2xx 都转成带 status 的 CloudSyncError */
async function request(input: string, init?: RequestInit): Promise<CloudRequirementDoc> {
  let res: Response;
  try {
    res = await fetch(input, { credentials: 'include', ...init });
  } catch (err) {
    throw new CloudSyncError(`网络请求失败：${(err as Error).message}`, 0);
  }
  if (!res.ok) throw new CloudSyncError(await readError(res), res.status);
  const data = (await res.json().catch(() => null)) as Partial<CloudRequirementDoc> | null;
  return {
    owner: data && typeof data.owner === 'string' ? data.owner : null,
    requirements: data && Array.isArray(data.requirements) ? data.requirements : [],
    updatedAt: data && typeof data.updatedAt === 'string' ? data.updatedAt : null,
    updatedBy: data && typeof data.updatedBy === 'string' ? data.updatedBy : null,
  };
}

/**
 * 拉取当前账号的云端需求文档。
 * @throws CloudSyncError 网络异常 / 非 2xx；status === 401 表示身份不可用
 */
export function fetchCloudRequirements(): Promise<CloudRequirementDoc> {
  return request(API, { headers: { accept: 'application/json' } });
}

/**
 * 整份覆盖上传当前需求列表到**当前账号**的云端空间。
 * @param list 待上传的完整需求数组
 * @returns 服务端写入后的文档（含新的 updatedAt）
 * @throws CloudSyncError 网络异常 / 非 2xx；status === 401 表示身份不可用
 */
export async function uploadCloudRequirements(list: Requirement[]): Promise<CloudRequirementDoc> {
  const doc = await request(API, {
    method: 'PUT',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ requirements: list }),
  });
  // 服务端响应体异常时按"上传的就是这份"兜底，避免提示条数变成 0
  return doc.requirements.length === 0 && list.length > 0 ? { ...doc, requirements: list } : doc;
}
