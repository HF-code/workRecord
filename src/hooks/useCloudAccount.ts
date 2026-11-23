/**
 * 云端同步账号身份：「构建用的邮箱」= devops 当前登录账号 email。
 *
 * 云端需求按该邮箱隔离（服务端 `data/requirements/<email>.json`），
 * 因此取不到邮箱时不提供任何云端能力（前端禁用按钮 + 服务端 401 兜底）。
 */
import { useCallback, useEffect, useState } from 'react';
import { fetchCurrentEmail, resetCurrentEmailCache } from '../build';

/** 身份状态：loading 查询中 / ready 可用 / unavailable 未识别到账号 */
export type CloudAccountStatus = 'loading' | 'ready' | 'unavailable';

export interface CloudAccount {
  status: CloudAccountStatus;
  /** 账号名（构建用的邮箱）；未识别到为 null */
  email: string | null;
  /** 不可用原因（可直接展示给用户）；可用或查询中为 null */
  reason: string | null;
  /** 重新查询身份（会清掉 email 缓存，用于 cookie 失效后重试） */
  refresh: () => void;
}

/**
 * 读取当前账号（构建用的邮箱）。
 * fetchCurrentEmail 内部有模块级缓存，多个页面重复 mount 只会真正请求一次。
 */
export function useCloudAccount(): CloudAccount {
  const [status, setStatus] = useState<CloudAccountStatus>('loading');
  const [email, setEmail] = useState<string | null>(null);
  const [reason, setReason] = useState<string | null>(null);
  /** 递增即触发重新查询 */
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let cancelled = false;
    void fetchCurrentEmail()
      .then((value) => {
        if (cancelled) return;
        setEmail(value);
        setReason(null);
        setStatus('ready');
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setEmail(null);
        setReason((err as Error).message);
        setStatus('unavailable');
      });
    return () => {
      cancelled = true;
    };
  }, [tick]);

  // 重新查询前清缓存：cookie 刚失效时缓存里的旧邮箱已不可用
  const refresh = useCallback(() => {
    resetCurrentEmailCache();
    setStatus('loading');
    setTick((v) => v + 1);
  }, []);

  return { status, email, reason, refresh };
}
