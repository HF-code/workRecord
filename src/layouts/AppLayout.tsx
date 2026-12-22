import { Layout, Menu, Tooltip } from 'antd';
import { BarChartOutlined, SettingOutlined, ThunderboltOutlined, UserOutlined } from '@ant-design/icons';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useBuildNotifications } from '../hooks/useBuildNotifications';
import { useCloudAccount } from '../hooks/useCloudAccount';
import OnboardingGuide from '../components/OnboardingGuide';

const { Header, Content } = Layout;

/** 工作记录公共布局，提供业务导航、账号信息及全局新手指引入口。 */
export default function AppLayout() {
  const navigate = useNavigate();
  const location = useLocation();
  // 全局构建完成通知（antd 弹窗 + 系统通知 + 标签页标题），跨路由生效
  useBuildNotifications();
  const isSettings = location.pathname.startsWith('/settings');
  const isQuickBuild = location.pathname.startsWith('/quick-build');
  const selectedKey = isSettings ? '/settings' : isQuickBuild ? '/quick-build' : '/';
  // 需求记录 / 系统配置页放开全屏宽度（项目配置表格列多，限宽过挤）；快速构建页保留限宽，表单全屏拉伸可读性差
  const maxWidth = isQuickBuild ? 1200 : undefined;
  // 构建用的邮箱：既是构建/制品查询的账号，也是云端需求数据的隔离账号，统一在右上角展示
  const cloudAccount = useCloudAccount();
  const accountLabel =
    cloudAccount.status === 'loading'
      ? '账号识别中…'
      : (cloudAccount.email ?? '未识别账号');
  const accountTip =
    cloudAccount.status === 'unavailable'
      ? `云端数据按账号隔离，当前不可用：${cloudAccount.reason ?? '请先登录运维平台'}`
      : '构建与云端数据均使用该账号（构建用的邮箱）';

  return (
    // Content 为唯一滚动容器：内容区整体滚动（需求记录页右栏/批量面板用 sticky 保持可见）
    <Layout style={{ height: '100vh', background: '#f5f5f5', overflow: 'hidden' }}>
      <Header
        style={{
          background: '#fff',
          display: 'flex',
          justifyContent: 'center',
          boxShadow: '0 1px 4px rgba(0,0,0,0.06)',
          borderBottom: '1px solid #f0f0f0',
          height: 56,
          lineHeight: 'normal',
          padding: 0,
          flexShrink: 0,
        }}
      >
        <div
          style={{
            width: '100%',
            display: 'flex',
            alignItems: 'center',
            gap: 32,
            padding: '0 16px',
          }}
        >
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 8,
              fontWeight: 700,
              fontSize: 16,
              color: '#1f1f1f',
              whiteSpace: 'nowrap',
            }}
          >
            <span
              style={{
                width: 8,
                height: 8,
                borderRadius: 2,
                background: 'linear-gradient(135deg, #1677ff, #69b1ff)',
              }}
            />
            工作记录
          </span>
          <Menu
            data-guide="header-nav"
            mode="horizontal"
            selectedKeys={[selectedKey]}
            style={{ flex: 1, borderBottom: 'none', fontWeight: 500 }}
            onClick={({ key }) => navigate(key)}
            items={[
              { key: '/', icon: <BarChartOutlined />, label: '需求记录' },
              { key: '/quick-build', icon: <ThunderboltOutlined />, label: '快速构建' },
              { key: '/settings', icon: <SettingOutlined />, label: '系统配置' },
            ]}
          />
          <OnboardingGuide />
          {/* 右上角账号：构建用的邮箱（同时是云端数据的隔离账号） */}
          <Tooltip title={accountTip}>
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                flexShrink: 0,
                fontSize: 13,
                color: cloudAccount.status === 'ready' ? '#595959' : '#bfbfbf',
                cursor: 'default',
                userSelect: 'none',
              }}
              data-testid="header-account"
              data-guide="header-account"
            >
              <UserOutlined />
              <span
                style={{
                  maxWidth: 240,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {accountLabel}
              </span>
            </span>
          </Tooltip>
        </div>
      </Header>
      <Content style={{ padding: 16, flex: 1, minHeight: 0, overflow: 'auto' }}>
        <div style={{ maxWidth, margin: '0 auto' }}>
          <Outlet />
        </div>
      </Content>
    </Layout>
  );
}
