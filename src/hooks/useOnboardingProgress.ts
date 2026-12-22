import { useState } from 'react';
import { GUIDE_CHAPTERS } from '../config/onboarding';

const STORAGE_KEY = 'work-tracker:onboarding:v1';

interface GuideProgress {
  welcomed: boolean;
  completed: string[];
}

/** 读取独立的学习记录；存储禁用或内容损坏时，仍可正常使用指引。 */
function loadProgress(): GuideProgress {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');
    if (value && typeof value === 'object') {
      const saved = value as Record<string, unknown>;
      const completed = Array.isArray(saved.completed) ? saved.completed : [];
      return {
        welcomed: saved.welcomed === true,
        completed: GUIDE_CHAPTERS.filter((chapter) => completed.includes(chapter.id)).map((chapter) => chapter.id),
      };
    }
  } catch {
    // 学习记录不可用不应阻断页面或业务数据。
  }
  return { welcomed: false, completed: [] };
}

/** 管理欢迎状态和已学章节，仅写入指引专属键，不改动业务存储。 */
export function useOnboardingProgress() {
  const [progress, setProgress] = useState(loadProgress);

  /** 同步更新当前会话；持久化失败时保留内存中的学习进度。 */
  const save = (next: GuideProgress) => {
    setProgress(next);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // 浏览器禁用持久化时，指引仍可继续。
    }
  };

  return {
    progress,
    acknowledge: () => save({ ...progress, welcomed: true }),
    complete: (id: string) => save({
      welcomed: true,
      completed: [...new Set([...progress.completed, id])],
    }),
  };
}
