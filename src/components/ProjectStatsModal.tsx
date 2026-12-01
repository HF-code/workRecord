import { useMemo } from 'react';
import { App as AntdApp, Button, Empty, Input, List, Modal, Typography } from 'antd';
import { CopyOutlined } from '@ant-design/icons';
import type { Requirement, Track } from '../types';
import type { BuildEnv } from '../build';
import { ALL_ENVS, trackEnvOf } from '../config/track';
import { copyText } from '../utils/clipboard';

interface Props {
  open: boolean;
  requirements: Requirement[];
  onClose: () => void;
}

/**
 * 单个项目的统计结果：
 * - `count`：涉及的需求数
 * - `envs`：相关需求各轨**当前环境**（取卡片环境下拉框的值，不是 items 里的开发分支名），去重
 */
interface ProjectStat {
  project: string;
  count: number;
  envs: BuildEnv[];
}

/** 双轨顺序：微赞在前，星享在后（与环境收集顺序一致） */
const TRACKS: Track[] = ['weizan', 'star'];

/**
 * 复制用的一行文本：`应用名【环境】【环境】`
 * 例：`userlive【pre】【pre-txnj】`（两条轨都已推进时依次拼接，无已开始轨时只输出应用名）
 */
function formatStatLine(stat: ProjectStat): string {
  return `${stat.project}${stat.envs.map((e) => `【${e}】`).join('')}`;
}

export default function ProjectStatsModal({ open, requirements, onClose }: Props) {
  const { message } = AntdApp.useApp();

  // 各项目的需求数（一条需求涉及多个项目时分别计数，同需求内同项目只计一次）；
  // 环境按项目去重收集：来自该需求各轨的「当前环境」（已移除/未开始的轨不参与）
  const stats = useMemo<ProjectStat[]>(() => {
    const map = new Map<string, ProjectStat>();
    for (const r of requirements) {
      const envs = TRACKS.map((track) => trackEnvOf(r, track)).filter((e): e is BuildEnv => e != null);
      const counted = new Set<string>();
      for (const it of r.items) {
        const project = it.project?.trim();
        if (!project) continue;
        let stat = map.get(project);
        if (!stat) {
          stat = { project, count: 0, envs: [] };
          map.set(project, stat);
        }
        for (const env of envs) {
          if (!stat.envs.includes(env)) stat.envs.push(env);
        }
        if (!counted.has(project)) {
          counted.add(project);
          stat.count += 1;
        }
      }
    }
    // 环境按双轨链路顺序排列（dev→…→master，preb-txnj→…→prod-txnj），不随登记顺序抖动
    for (const stat of map.values()) {
      stat.envs.sort((a, b) => ALL_ENVS.indexOf(a) - ALL_ENVS.indexOf(b));
    }
    return [...map.values()].sort((a, b) => b.count - a.count);
  }, [requirements]);

  const namesText = stats.map(formatStatLine).join('\n');

  const handleCopy = async () => {
    const ok = await copyText(namesText);
    if (ok) {
      message.success('已复制');
    } else {
      message.error('复制失败，请手动选择内容复制');
    }
  };

  return (
    <Modal
      title={`涉及项目（${stats.length} 个）`}
      open={open}
      onCancel={onClose}
      width={420}
      footer={null}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          当前筛选结果共 {requirements.length} 条需求，按需求数排序
        </Typography.Text>
        <Button
          type="primary"
          size="small"
          icon={<CopyOutlined />}
          onClick={handleCopy}
          disabled={stats.length === 0}
        >
          复制项目名
        </Button>
      </div>
      <Input.TextArea
        readOnly
        value={namesText}
        autoSize={{ minRows: 3, maxRows: 8 }}
        style={{ fontFamily: 'monospace', fontSize: 12, margin: '8px 0' }}
        onFocus={(e) => e.target.select()}
      />
      <List
        size="small"
        dataSource={stats}
        locale={{ emptyText: <Empty description="当前筛选结果不涉及任何项目" /> }}
        style={{ maxHeight: 300, overflow: 'auto' }}
        renderItem={(stat) => (
          <List.Item style={{ padding: '6px 0' }}>
            <span>{formatStatLine(stat)}</span>
            <span style={{ marginLeft: 'auto', color: '#999', fontSize: 12 }}>{stat.count} 条</span>
          </List.Item>
        )}
      />
    </Modal>
  );
}
