import { useEffect, useRef, useState } from 'react';
import { Button, Drawer, Progress, Space, Steps, Tag, Tour, Typography } from 'antd';
import type { TourProps } from 'antd';
import { ArrowRightOutlined, BookOutlined, CheckCircleFilled, CompassOutlined, PlayCircleOutlined } from '@ant-design/icons';
import { useLocation, useNavigate } from 'react-router-dom';
import { GUIDE_CHAPTERS } from '../config/onboarding';
import { useOnboardingProgress } from '../hooks/useOnboardingProgress';
import './OnboardingGuide.css';

/** 新手教程中心与跨页面高亮导览；只讲解入口，不执行业务操作。 */
export default function OnboardingGuide() {
  const navigate = useNavigate();
  const location = useLocation();
  const { progress, acknowledge, complete } = useOnboardingProgress();
  const [centerOpen, setCenterOpen] = useState(() => !progress.welcomed);
  const [chapterId, setChapterId] = useState(GUIDE_CHAPTERS[0].id);
  const [tourOpen, setTourOpen] = useState(false);
  const [current, setCurrent] = useState(0);
  const [readyKey, setReadyKey] = useState<string | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const chapter = GUIDE_CHAPTERS.find((item) => item.id === chapterId) ?? GUIDE_CHAPTERS[0];
  const step = chapter.steps[current];
  const stepKey = `${chapter.id}:${current}:${location.pathname}`;
  const allCompleted = progress.completed.length === GUIDE_CHAPTERS.length;
  const nextChapter = GUIDE_CHAPTERS.find((item) => item.id !== chapter.id && !progress.completed.includes(item.id));

  useEffect(() => {
    if (!tourOpen) return;
    if (location.pathname !== step.path) {
      navigate(step.path);
      return;
    }
    // 路由页面提交并完成一帧布局后才打开 Tour，避免定位上一页或产生闪烁。
    const frame = requestAnimationFrame(() => setReadyKey(stepKey));
    return () => cancelAnimationFrame(frame);
  }, [tourOpen, step.path, stepKey, location.pathname, navigate]);

  useEffect(() => {
    if (!tourOpen) return;
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setTourOpen(false);
        setCenterOpen(true);
      }
    };
    document.addEventListener('keydown', handleEscape);
    return () => document.removeEventListener('keydown', handleEscape);
  }, [tourOpen]);

  /** 开始当前章节；导览只通过路由导航及遮罩定位页面。 */
  const startTour = () => {
    acknowledge();
    setCenterOpen(false);
    setCurrent(0);
    setReadyKey(null);
    setTourOpen(true);
  };

  /** 完成章节后返回教程中心，保留学习记录以便继续或重看。 */
  const finishChapter = () => {
    complete(chapter.id);
    setTourOpen(false);
    setCenterOpen(true);
  };

  const tourSteps: TourProps['steps'] = chapter.steps.map((item, index) => {
    const target = document.querySelector<HTMLElement>(`[data-guide="${item.target}"]`);
    return {
      title: item.title,
      description: (
        <div className="onboarding-tour-description">
          <p>{item.description}</p>
          {item.emptyHint && !target && (
            <p className="onboarding-tour-hint">{item.emptyHint}</p>
          )}
        </div>
      ),
      target,
      nextButtonProps: { children: index === chapter.steps.length - 1 ? '完成本节' : '下一步' },
      prevButtonProps: { children: '上一步' },
    };
  });

  return (
    <>
      <Button
        ref={triggerRef}
        icon={<CompassOutlined />}
        className="onboarding-trigger"
        onClick={() => { acknowledge(); setCenterOpen(true); }}
        data-testid="onboarding-open"
      >
        新手指引
      </Button>
      <Drawer
        title={<Space><BookOutlined />新手指引</Space>}
        open={centerOpen}
        width={920}
        rootClassName="onboarding-drawer"
        onClose={() => { acknowledge(); setCenterOpen(false); }}
        afterOpenChange={(open) => { if (!open && !tourOpen) triggerRef.current?.focus(); }}
        footer={
          <div className="onboarding-footer">
            <Typography.Text type="secondary">随时从顶部「新手指引」回来继续</Typography.Text>
            <Button onClick={() => { acknowledge(); setCenterOpen(false); }}>先去使用</Button>
          </div>
        }
      >
        <section className="onboarding-welcome">
          <div className="onboarding-eyebrow"><CompassOutlined /> WORK TRACKER · 使用指南</div>
          <Typography.Title level={2}>{allCompleted ? '已掌握工作记录的全部功能' : '从第一条需求，到每一次交付'}</Typography.Title>
          <Typography.Paragraph>
            按你的节奏，认识需求、构建与配置。先读操作步骤，再跟随页面导览找到入口。
          </Typography.Paragraph>
          <div className="onboarding-progress-label">
            <span>{progress.completed.length === 0 ? '从「开始前的准备」开始，也可以直接选择感兴趣的功能' : '你的学习进度'}</span>
            <span>{progress.completed.length} / {GUIDE_CHAPTERS.length} 节已学</span>
          </div>
          <Progress percent={Math.round(progress.completed.length / GUIDE_CHAPTERS.length * 100)} showInfo={false} strokeColor="#1f1f1f" size="small" />
        </section>
        <div className="onboarding-content">
          <nav className="onboarding-chapters" aria-label="指引章节">
            {GUIDE_CHAPTERS.map((item, index) => (
              <button
                key={item.id}
                type="button"
                className={`onboarding-chapter${item.id === chapterId ? ' is-active' : ''}`}
                aria-current={item.id === chapterId ? 'step' : undefined}
                onClick={() => { setChapterId(item.id); setCurrent(0); }}
              >
                <span className="onboarding-chapter-number">
                  {progress.completed.includes(item.id) ? <CheckCircleFilled aria-label="已学" /> : String(index + 1).padStart(2, '0')}
                </span>
                <span><strong>{item.title}</strong><small>{item.summary}</small></span>
              </button>
            ))}
          </nav>
          <section className="onboarding-lesson" aria-label={chapter.title} key={chapter.id}>
            <Space size={8}>
              <Tag bordered={false}>约 {chapter.duration}</Tag>
              {progress.completed.includes(chapter.id) && <Tag color="success" bordered={false}>已学 · 可随时重看</Tag>}
            </Space>
            <Typography.Title level={3}>{chapter.title}</Typography.Title>
            <Typography.Paragraph type="secondary">{chapter.outcome}</Typography.Paragraph>
            <Steps
              direction="vertical"
              size="small"
              current={-1}
              items={chapter.instructions.map((item) => ({ title: item.title, description: item.content }))}
            />
            <div className="onboarding-tip"><strong>使用提示</strong><p>{chapter.tip}</p></div>
            <div className="onboarding-lesson-actions">
              <Button type="primary" icon={<PlayCircleOutlined />} onClick={startTour}>开始页面导览</Button>
              {!progress.completed.includes(chapter.id) ? (
                <Button onClick={finishChapter}>已读，标记学完</Button>
              ) : nextChapter ? (
                <Button icon={<ArrowRightOutlined />} onClick={() => { setChapterId(nextChapter.id); setCurrent(0); }}>学习下一节</Button>
              ) : null}
            </div>
            <Typography.Paragraph type="secondary" className="onboarding-note">导览只讲解页面入口，结束后可自行操作。按 Esc 可退出导览。</Typography.Paragraph>
          </section>
        </div>
      </Drawer>
      <Tour
        open={tourOpen && location.pathname === step.path && readyKey === stepKey}
        current={current}
        steps={tourSteps}
        zIndex={1101}
        mask={{ style: { zIndex: 1100 } }}
        disabledInteraction
        scrollIntoViewOptions={{ block: 'center', inline: 'nearest', behavior: 'instant' }}
        onChange={(index) => { setReadyKey(null); setCurrent(index); }}
        onClose={() => { setTourOpen(false); setCenterOpen(true); }}
        onFinish={finishChapter}
        rootClassName="onboarding-tour"
        indicatorsRender={(index, total) => <span className="onboarding-tour-counter">{index + 1} / {total}</span>}
      />
    </>
  );
}
