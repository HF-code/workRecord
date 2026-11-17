/**
 * 需求数据云端同步 API（同源 /api/requirements）。
 *
 * 服务端把整份需求列表落盘到运行包 `data/requirements.json`，
 * 是浏览器 localStorage 之外的第二份持久化——换浏览器 / 换访问地址（origin 变化）后可取回。
 *
 * 约定：接口是**整份覆盖**语义，不做增量与冲突合并；调用方负责在覆盖前做二次确认。
 */
import type { Requirement } from '../types';

/** 云端需求文档（GET/PUT 返回结构） */
export interface CloudRequirementDoc {
  requirements: Requirement[];
  /** 最近一次写入时间（ISO 字符串）；从未写入为 null */
  updatedAt: string | null;
  /** 最近一次写入者 email；无法识别身份时为 null */
  updatedBy: string | null;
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

/**
 * 拉取云端需求文档。
 * @throws Error 网络异常或服务端非 2xx（文案可直接展示）
 */
export async function fetchCloudRequirements(): Promise<CloudRequirementDoc> {
  const res = await fetch(API, { headers: { accept: 'application/json' } });
  if (!res.ok) throw new Error(await readError(res));
  const data = (await res.json()) as Partial<CloudRequirementDoc>;
  return {
    requirements: Array.isArray(data.requirements) ? data.requirements : [],
    updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : null,
    updatedBy: typeof data.updatedBy === 'string' ? data.updatedBy : null,
  };
}

/**
 * 整份覆盖上传当前需求列表到云端。
 * @param list 待上传的完整需求数组
 * @returns 服务端写入后的文档（含新的 updatedAt）
 * @throws Error 网络异常或服务端非 2xx（文案可直接展示）
 */
export async function uploadCloudRequirements(list: Requirement[]): Promise<CloudRequirementDoc> {
  const res = await fetch(API, {
    method: 'PUT',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ requirements: list }),
  });
  if (!res.ok) throw new Error(await readError(res));
  const data = (await res.json()) as Partial<CloudRequirementDoc>;
  return {
    requirements: Array.isArray(data.requirements) ? data.requirements : list,
    updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : new Date().toISOString(),
    updatedBy: typeof data.updatedBy === 'string' ? data.updatedBy : null,
  };
}
