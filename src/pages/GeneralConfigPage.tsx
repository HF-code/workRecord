import { useState } from 'react';
import { Alert, Button, Card, InputNumber, Space, Switch, Typography } from 'antd';
import dayjs from 'dayjs';
import { useBuildConfig } from '../hooks/useBuildConfig';
import { useCloudAccount } from '../hooks/useCloudAccount';
import { loadAutoSyncCloud, loadCloudSyncedAt, saveAutoSyncCloud } from '../storage';

const { Title, Paragraph, Text } = Typography;

/** 通用构建配置：构建轮询间隔、需求数据自动同步云端等系统级参数。 */
export default function GeneralConfigPage() {
  const { pollInterval, defaultPollInterval, minPollInterval, setPollInterval } = useBuildConfig();
  const [autoSyncCloud, setAutoSyncCloud] = useState(() => loadAutoSyncCloud());
  // 上次同步时间只在进入页面时读一次；本页不做同步动作，无需实时刷新
  const [cloudSyncedAt] = useState(() => loadCloudSyncedAt());
  // 云端数据按「构建用的邮箱」隔离：识别不到账号时本功能整体不可用
  const cloudAccount = useCloudAccount();
  const cloudReady = cloudAccount.status === 'ready';

  /** 切换自动同步开关：立即落 localStorage，需求页下次改动即按新值执行 */
  const handleToggleAutoSync = (on: boolean) => {
    setAutoSyncCloud(on);
    saveAutoSyncCloud(on);
  };

  return (
    <Card title="通用配置" style={{ maxWidth: 720 }} data-guide="general-config">
      <Space direction="vertical" size="large" style={{ width: '100%' }}>
        <div>
          <Title level={5} style={{ marginTop: 0 }}>
            构建轮询间隔（秒）
          </Title>
          <Paragraph type="secondary" style={{ marginBottom: 12 }}>
            点击构建后，若返回「上一任务尚未完成，请耐心等待」，将按此间隔自动重试触发本次构建。
            默认 {defaultPollInterval} 秒，最小 {minPollInterval} 秒，最大不限制。
          </Paragraph>
          <Space>
            <InputNumber
              min={minPollInterval}
              step={1}
              value={pollInterval}
              onChange={(v) => {
                if (v == null) return;
                setPollInterval(v);
              }}
              style={{ width: 160 }}
              addonAfter="秒"
            />
            <Button onClick={() => setPollInterval(defaultPollInterval)}>恢复默认</Button>
          </Space>
          <div style={{ marginTop: 8 }}>
            <Text type="secondary" style={{ fontSize: 12 }}>
              当前生效值：{pollInterval} 秒（最小 {minPollInterval} 秒）
            </Text>
          </div>
        </div>

        <div>
          <Title level={5} style={{ marginTop: 0 }}>
            自动同步云端
          </Title>
          <Paragraph type="secondary" style={{ marginBottom: 12 }}>
            开启后，需求的新增 / 修改 / 删除在本地保存约 1 秒后，自动整份上传到服务端
            （运行包 <Text code>data/requirements/&lt;构建用的邮箱&gt;.json</Text>），作为浏览器本地缓存之外的第二份持久化。
            云端数据按「构建用的邮箱」隔离，一个账号一份数据，账号之间互不可见；
            <Text strong>未识别到账号时本功能不可用</Text>。
          </Paragraph>
          <Space align="center">
            <Switch
              checked={autoSyncCloud && cloudReady}
              onChange={handleToggleAutoSync}
              disabled={!cloudReady}
              data-testid="auto-sync-cloud-switch"
            />
            <Text>
              {!cloudReady
                ? '不可用（未识别到账号）'
                : autoSyncCloud
                  ? '已开启（默认）'
                  : '已关闭（仅手动上传）'}
            </Text>
          </Space>
          <div style={{ marginTop: 8 }}>
            <Text type="secondary" style={{ fontSize: 12 }}>
              当前账号：
              {cloudAccount.status === 'loading'
                ? '识别中…'
                : (cloudAccount.email ?? '未识别到（请先登录运维平台）')}
            </Text>
          </div>
          <div style={{ marginTop: 4 }}>
            <Text type="secondary" style={{ fontSize: 12 }}>
              上次同步到云端：
              {cloudSyncedAt ? dayjs(cloudSyncedAt).format('YYYY-MM-DD HH:mm:ss') : '从未同步'}
            </Text>
          </div>
          {cloudAccount.status === 'unavailable' ? (
            <Alert
              type="warning"
              showIcon
              style={{ marginTop: 12 }}
              message="云端同步不可用：未识别到账号（构建用的邮箱）"
              description={cloudAccount.reason ?? '请先登录运维平台后刷新页面'}
            />
          ) : null}
        </div>
      </Space>
    </Card>
  );
}
