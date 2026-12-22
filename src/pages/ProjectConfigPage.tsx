import { useMemo, useEffect, useState } from 'react';
import {
  App as AntdApp,
  Button,
  Card,
  Empty,
  Form,
  Input,
  Modal,
  Popconfirm,
  Select,
  Switch,
  Table,
  Tag,
  Tooltip,
} from 'antd';
import { PlusOutlined, SyncOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import type { ColumnsType } from 'antd/es/table';
import { DEVOPS_GROUPS, type DevopsApp, type DevopsGroup } from '../config/devopsApps';
import type { BranchConfig } from '../config/branches';
import { fetchDevopsApps } from '../build';
import { useDevopsApps, useBranches } from '../hooks/useWorkTracker';
import { loadAutoBuildOnFail, saveAutoBuildOnFail } from '../storage';

const GROUP_COLORS: Record<DevopsGroup, string> = {
  JenkinsFrontweb: 'blue',
  JenkinsPAAS: 'purple',
};

interface AddFormValues {
  group: DevopsGroup;
  app: string;
  alias?: string;
  aliases?: string[];
  gitUrl?: string;
}

/** 行内文本编辑：失焦/回车保存（Git 地址 / 官方别名共用） */
function InlineTextInput({ value, placeholder, onSave }: { value?: string; placeholder?: string; onSave: (v: string) => void }) {
  const [text, setText] = useState(value ?? '');

  useEffect(() => {
    setText(value ?? '');
  }, [value]);

  const save = () => {
    const trimmed = text.trim();
    if (trimmed !== (value ?? '')) onSave(trimmed);
  };

  return (
    <Input
      size="small"
      variant="filled"
      placeholder={placeholder}
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={save}
      onPressEnter={save}
    />
  );
}

/** 覆盖编辑行：环境标识 + 构建命令 */
interface OverrideRow {
  env: string;
  cmd: string;
}

/**
 * 「构建命令覆盖」编辑弹窗：维护某项目的 buildOtherOverrides（环境标识 → 构建命令）。
 * 动态行编辑：环境下拉（不允许重复选择）+ 命令输入；空行/空命令保存时剔除；
 * 全部清空则存 undefined（彻底回退到分支配置/环境本身）。
 */
function BuildOtherOverridesModal({
  app,
  branches,
  onClose,
  onSave,
}: {
  /** 当前编辑的项目（null = 关闭） */
  app: DevopsApp | null;
  branches: BranchConfig[];
  onClose: () => void;
  onSave: (appName: string, overrides: Record<string, string> | undefined) => void;
}) {
  const [rows, setRows] = useState<OverrideRow[]>([]);

  // 每次打开按当前项目初始化行（关闭时 app=null 不重置，避免关闭动画闪空）
  useEffect(() => {
    if (app) {
      const ov = app.buildOtherOverrides ?? {};
      setRows(Object.entries(ov).map(([env, cmd]) => ({ env, cmd })));
    }
  }, [app]);

  const updateRow = (idx: number, patch: Partial<OverrideRow>) => {
    setRows((list) => list.map((r, i) => (i === idx ? { ...r, ...patch } : r)));
  };

  const removeRow = (idx: number) => {
    setRows((list) => list.filter((_, i) => i !== idx));
  };

  const addRow = () => {
    setRows((list) => [...list, { env: '', cmd: '' }]);
  };

  const handleOk = () => {
    if (!app) return;
    const record: Record<string, string> = {};
    for (const r of rows) {
      const env = r.env.trim();
      const cmd = r.cmd.trim();
      // 剔除空行；重复环境保首个（下拉已禁用重复项，此处防御）
      if (env && cmd && !(env in record)) record[env] = cmd;
    }
    onSave(app.app, Object.keys(record).length > 0 ? record : undefined);
    onClose();
  };

  return (
    <Modal
      title={app ? `构建命令覆盖 - ${app.app}` : '构建命令覆盖'}
      open={!!app}
      onOk={handleOk}
      onCancel={onClose}
      okText="保存"
      cancelText="取消"
      destroyOnHidden
    >
      <div style={{ color: '#888', fontSize: 12, marginBottom: 12 }}>
        该项目在指定环境构建时，build_other 使用此处命令而非分支配置；未配置的环境不受影响
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {rows.map((row, idx) => (
          <div key={idx} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <Select
              size="small"
              placeholder="环境"
              value={row.env || undefined}
              onChange={(v) => updateRow(idx, { env: v })}
              options={branches.map((b) => ({
                label: b.label,
                value: b.value,
                // 已被其他行选中的环境禁止重复选择
                disabled: rows.some((r, i) => i !== idx && r.env === b.value),
              }))}
              style={{ width: 160, flexShrink: 0 }}
            />
            <Input
              size="small"
              placeholder="构建命令（build_other）"
              value={row.cmd}
              onChange={(e) => updateRow(idx, { cmd: e.target.value })}
              style={{ flex: 1 }}
            />
            <Button type="text" size="small" danger onClick={() => removeRow(idx)}>
              删除
            </Button>
          </div>
        ))}
        <Button type="dashed" size="small" onClick={addRow} block>
          + 添加一行
        </Button>
      </div>
    </Modal>
  );
}

export default function ProjectConfigPage() {
  const { apps, syncedAt, add, remove, update, mergeSynced } = useDevopsApps();
  const { branches } = useBranches();
  const { message } = AntdApp.useApp();
  const [syncing, setSyncing] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [keyword, setKeyword] = useState('');
  const [autoBuildOnFail, setAutoBuildOnFail] = useState<boolean>(() => loadAutoBuildOnFail());
  /** 正在编辑「构建命令覆盖」的项目（null = 弹窗关闭） */
  const [overridesApp, setOverridesApp] = useState<DevopsApp | null>(null);
  const [form] = Form.useForm<AddFormValues>();

  const handleToggleAutoBuild = (checked: boolean) => {
    setAutoBuildOnFail(checked);
    saveAutoBuildOnFail(checked);
  };

  // 按项目名 / 官方别名 / 私有别名 / Git 地址模糊过滤
  const filteredApps = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    if (!kw) return apps;
    return apps.filter((a) => {
      const alias = (a.alias ?? '').toLowerCase();
      const gitUrl = (a.gitUrl ?? '').toLowerCase();
      const aliases = (a.aliases ?? []).map((s) => s.toLowerCase());
      return (
        a.app.toLowerCase().includes(kw) ||
        alias.includes(kw) ||
        gitUrl.includes(kw) ||
        aliases.some((s) => s.includes(kw))
      );
    });
  }, [apps, keyword]);

  const handleSync = async () => {
    setSyncing(true);
    try {
      const remote = await fetchDevopsApps();
      const added = mergeSynced(remote);
      message.success(added > 0 ? `同步完成，新增 ${added} 个项目` : '同步完成，项目列表已是最新');
    } catch (e) {
      message.error((e as Error).message || '同步失败，请稍后重试');
    } finally {
      setSyncing(false);
    }
  };

  const handleAdd = async () => {
    const values = await form.validateFields();
    const app: DevopsApp = {
      app: values.app.trim(),
      alias: values.alias?.trim() ?? '',
      group: values.group,
      aliases: (values.aliases ?? []).map((s) => s.trim()).filter(Boolean),
      gitUrl: values.gitUrl?.trim() || undefined,
    };
    if (!add(app)) {
      message.warning('该项目已存在');
      return;
    }
    message.success('已添加');
    setAddOpen(false);
  };

  const columns: ColumnsType<DevopsApp> = [
    {
      title: '分组',
      dataIndex: 'group',
      key: 'group',
      width: 160,
      render: (group: DevopsGroup) => <Tag color={GROUP_COLORS[group]}>{group}</Tag>,
      filters: DEVOPS_GROUPS.map((g) => ({ text: g, value: g })),
      onFilter: (value, record) => record.group === value,
    },
    {
      title: '项目名',
      dataIndex: 'app',
      key: 'app',
      width: 220,
      render: (app: string) => <span style={{ fontFamily: 'monospace' }}>{app}</span>,
      sorter: (a, b) => a.app.localeCompare(b.app),
      defaultSortOrder: 'ascend',
    },
    {
      title: '别名',
      dataIndex: 'alias',
      key: 'alias',
      width: 180,
      render: (alias: string, record) => (
        <InlineTextInput
          value={alias}
          placeholder="官方别名（同步会刷新）"
          onSave={(v) => update(record.app, { alias: v })}
        />
      ),
    },
    {
      title: (
        <Tooltip title="用户私有别名（俗称/缩写/历史名），快速构建粘贴与搜索均按此识别；一键同步不会覆盖">
          更多别名
        </Tooltip>
      ),
      dataIndex: 'aliases',
      key: 'aliases',
      width: 200,
      render: (aliases: string[] | undefined, record) => (
        <Select
          mode="tags"
          size="small"
          variant="filled"
          placeholder="回车添加，如：客服"
          value={aliases ?? []}
          onChange={(vals) =>
            update(record.app, { aliases: vals.map((v) => v.trim()).filter(Boolean) })
          }
          suffixIcon={null}
          open={false}
          style={{ width: '100%' }}
          data-testid={`project-config-aliases-${record.app}`}
        />
      ),
    },
    {
      title: 'Git 仓库地址',
      dataIndex: 'gitUrl',
      key: 'gitUrl',
      render: (gitUrl: string | undefined, record) => (
        <InlineTextInput
          value={gitUrl}
          placeholder="选填，如 git@gitlab.vzan.com:group/repo.git"
          onSave={(v) => update(record.app, { gitUrl: v || undefined })}
        />
      ),
    },
    {
      title: (
        <Tooltip title="个别项目在指定环境的构建命令（build_other）与分支配置不一致时在此覆盖；未配置的环境走分支配置">
          构建命令覆盖
        </Tooltip>
      ),
      dataIndex: 'buildOtherOverrides',
      key: 'buildOtherOverrides',
      width: 190,
      render: (overrides: Record<string, string> | undefined, record) => {
        const entries = Object.entries(overrides ?? {});
        return (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, alignItems: 'center' }}>
            {entries.length === 0 ? (
              <span style={{ color: '#bbb' }}>—</span>
            ) : (
              entries.map(([env, cmd]) => (
                <Tag key={env} style={{ marginInlineEnd: 0 }}>
                  {env}→{cmd}
                </Tag>
              ))
            )}
            <Button
              type="link"
              size="small"
              style={{ padding: 0 }}
              onClick={() => setOverridesApp(record)}
              data-testid={`project-config-overrides-edit-${record.app}`}
            >
              编辑
            </Button>
          </div>
        );
      },
    },
    {
      title: (
        <Tooltip title="构建默认跳过该项目（如固定不单独构建的小程序）：卡片构建、批量构建、快速构建都生效；提交 MR 不受影响，仍会为全部项目生成预填链接。快速构建页可用「本次包含」开关临时纳入">
          不参与构建
        </Tooltip>
      ),
      dataIndex: 'excludeFromBuild',
      key: 'excludeFromBuild',
      width: 110,
      render: (excluded: boolean | undefined, record) => (
        <Switch
          checked={!!excluded}
          onChange={(v) => update(record.app, { excludeFromBuild: v })}
          data-testid={`project-config-exclude-switch-${record.app}`}
        />
      ),
    },
    {
      title: '操作',
      key: 'actions',
      width: 90,
      render: (_, record) => (
        <Popconfirm
          title="删除该项目？"
          description="不影响已登记需求中的记录"
          okText="删除"
          cancelText="取消"
          okButtonProps={{ danger: true }}
          onConfirm={() => {
            remove(record.app);
            message.success('已删除');
          }}
        >
          <Button type="link" size="small" danger>
            删除
          </Button>
        </Popconfirm>
      ),
    },
  ];

  return (
    <Card>
      <div
        data-guide="project-config"
        style={{
          display: 'flex',
          justifyContent: 'flex-end',
          alignItems: 'center',
          marginBottom: 8,
        }}
      >
        <div style={{ display: 'flex', gap: 8 }}>
          <Input.Search
            allowClear
            placeholder="搜索项目名 / 别名 / 更多别名 / Git 地址"
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            style={{ width: 280 }}
            data-testid="project-config-search-input"
          />
          <Button type="dashed" icon={<PlusOutlined />} onClick={() => setAddOpen(true)}>
            新增项目
          </Button>
          <Button
            type="primary"
            icon={<SyncOutlined />}
            loading={syncing}
            onClick={() => void handleSync()}
          >
            一键同步
          </Button>
        </div>
      </div>
      <div style={{ color: '#888', fontSize: 12, marginBottom: 12 }}>
        共 {apps.length} 个项目
        {keyword.trim() && `（匹配 ${filteredApps.length} 个）`} · 最近同步：
        {syncedAt ? dayjs(syncedAt).format('YYYY-MM-DD HH:mm') : '从未同步'}
      </div>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          marginBottom: 12,
          padding: '8px 12px',
          background: '#fafafa',
          borderRadius: 6,
        }}
      >
        <Switch
          checked={autoBuildOnFail}
          onChange={handleToggleAutoBuild}
          data-testid="project-config-auto-build-switch"
        />
        <span style={{ fontWeight: 500 }}>失败自动构建</span>
        <span style={{ color: '#888', fontSize: 12 }}>
          构建返回「上一任务尚未完成」时按配置间隔自动轮询重试（默认开启）
        </span>
      </div>
      <Table<DevopsApp>
        rowKey="app"
        bordered
        size="middle"
        columns={columns}
        dataSource={filteredApps}
        pagination={{ pageSize: 20, showSizeChanger: false, hideOnSinglePage: true }}
        locale={{
          emptyText: (
            <Empty
              description={keyword.trim() ? '没有匹配的项目' : '暂无项目，点击右上角「一键同步」拉取'}
            />
          ),
        }}
      />

      <Modal
        title="新增项目"
        open={addOpen}
        onOk={() => void handleAdd()}
        onCancel={() => setAddOpen(false)}
        okText="添加"
        cancelText="取消"
        destroyOnHidden
      >
        <Form form={form} layout="vertical" preserve={false} initialValues={{ group: 'JenkinsFrontweb' }}>
          <Form.Item name="group" label="分组" rules={[{ required: true, message: '请选择分组' }]}>
            <Select options={DEVOPS_GROUPS.map((g) => ({ label: g, value: g }))} />
          </Form.Item>
          <Form.Item
            name="app"
            label="项目名"
            rules={[{ required: true, whitespace: true, message: '请输入项目名' }]}
          >
            <Input placeholder="与运维平台 app 名一致，如 live-h5-2" maxLength={100} />
          </Form.Item>
          <Form.Item name="alias" label="别名">
            <Input placeholder="选填，中文说明（一键同步会按运维平台刷新）" maxLength={100} />
          </Form.Item>
          <Form.Item name="aliases" label="更多别名">
            <Select
              mode="tags"
              placeholder="选填，俗称/缩写/历史名，回车添加多个"
              suffixIcon={null}
              open={false}
              tokenSeparators={[',', '，', ' ']}
            />
          </Form.Item>
          <Form.Item name="gitUrl" label="Git 仓库地址">
            <Input placeholder="选填，如 git@gitlab.vzan.com:group/repo.git" maxLength={200} />
          </Form.Item>
        </Form>
      </Modal>

      {/* 构建命令覆盖编辑弹窗（onSave 写回项目配置；空记录置 undefined 彻底移除覆盖） */}
      <BuildOtherOverridesModal
        app={overridesApp}
        branches={branches}
        onClose={() => setOverridesApp(null)}
        onSave={(appName, overrides) => {
          update(appName, { buildOtherOverrides: overrides });
          message.success('已保存构建命令覆盖');
        }}
      />
    </Card>
  );
}
