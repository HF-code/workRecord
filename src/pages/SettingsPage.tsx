import { useNavigate, useParams } from 'react-router-dom';
import { App as AntdApp, Button, Card, Layout, Menu, Typography, Upload } from 'antd';
import {
  ApartmentOutlined,
  AppstoreOutlined,
  DownloadOutlined,
  ImportOutlined,
  RobotOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import BranchConfigPage from './BranchConfigPage';
import ProjectConfigPage from './ProjectConfigPage';
import GeneralConfigPage from './GeneralConfigPage';
import DingTalkPage from './DingTalkPage';
import { applySettingsBundle, loadSettingsBundle } from '../storage';

const { Sider, Content } = Layout;

const SUBMENU = [
  { key: 'branches', label: '分支配置', icon: <ApartmentOutlined /> },
  { key: 'projects', label: '项目配置', icon: <AppstoreOutlined /> },
  { key: 'general', label: '通用配置', icon: <AppstoreOutlined /> },
  { key: 'dingtalk', label: '外接钉钉', icon: <RobotOutlined /> },
];

/** 根据当前 sub 参数直接渲染对应子配置，避免嵌套 Routes 因动态段导致匹配空白 */
function renderSub(sub?: string) {
  if (sub === 'projects') return <ProjectConfigPage />;
  if (sub === 'general') return <GeneralConfigPage />;
  if (sub === 'dingtalk') return <DingTalkPage />;
  return <BranchConfigPage />;
}

/** 导出全部配置（分支/项目/通用开关，不含需求业务数据）为 JSON 文件下载 */
function downloadSettingsBundle(): void {
  const bundle = loadSettingsBundle();
  const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `work-tracker-settings-${dayjs().format('YYYYMMDD-HHmm')}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export default function SettingsPage() {
  const navigate = useNavigate();
  const { sub } = useParams();
  const { message } = AntdApp.useApp();
  const active =
    sub && (sub === 'branches' || sub === 'projects' || sub === 'general' || sub === 'dingtalk')
      ? sub
      : 'branches';

  /** 导出配置：全部配置打包下载 */
  const handleExport = () => {
    downloadSettingsBundle();
    message.success('已导出全部配置');
  };

  /**
   * 导入配置：读文件 → 校验写入 localStorage → 刷新页面。
   * 刷新原因：各配置 hook 分散在各组件内惰性初始化，无跨组件同步机制，reload 最可靠。
   */
  const handleImportFile = async (file: File) => {
    try {
      const text = await file.text();
      applySettingsBundle(JSON.parse(text));
      message.success('配置已导入，页面即将刷新生效');
      setTimeout(() => window.location.reload(), 800);
    } catch (e) {
      message.error((e as Error).message || '导入失败，请确认文件为配置导出包');
    }
  };

  return (
    <Card>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <Typography.Title level={4} style={{ marginTop: 0, marginBottom: 16 }}>
          系统配置
        </Typography.Title>
        <div style={{ display: 'flex', gap: 8 }} data-guide="settings-transfer">
          <Button icon={<DownloadOutlined />} onClick={handleExport} data-testid="settings-export-button">
            导出配置
          </Button>
          <Upload
            accept=".json,application/json"
            showUploadList={false}
            beforeUpload={(file) => {
              void handleImportFile(file);
              return false;
            }}
          >
            <Button icon={<ImportOutlined />} data-testid="settings-import-button">
              导入配置
            </Button>
          </Upload>
        </div>
      </div>
      <Layout style={{ background: 'transparent' }}>
        <Sider width={180} theme="light" style={{ background: 'transparent' }}>
          <Menu
            mode="inline"
            selectedKeys={[active]}
            onClick={({ key }) => navigate(`/settings/${key}`)}
            items={SUBMENU}
            style={{ borderInlineEnd: 'none' }}
          />
        </Sider>
        <Content style={{ padding: '0 0 0 16px' }}>{renderSub(sub)}</Content>
      </Layout>
    </Card>
  );
}
