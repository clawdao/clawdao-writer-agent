import { useEffect, useMemo, useState } from 'react';
import { Card, Layout, Typography, Tag, Space, Spin, Alert, Tabs, Divider, Button } from 'antd';
import { FileTextOutlined, PictureOutlined, ReloadOutlined } from '@ant-design/icons';
import { mdToHtml } from './mdToHtml';

const { Header, Content, Sider } = Layout;
const { Title, Paragraph } = Typography;

interface Summary {
  title: string;
  md: string;
  chars: number;
}

interface Section {
  id: string;
  title: string;
  content: string;
}

function parseSections(md: string): { meta: Record<string, string>; sections: Section[]; title: string } {
  const meta: Record<string, string> = {};
  let body = md;
  const fm = md.match(/^---\n([\s\S]*?)\n---\n/);
  if (fm) {
    for (const line of fm[1].split('\n')) {
      const m = line.match(/^(\w+):\s*(.*)$/);
      if (m) meta[m[1]] = m[2].replace(/^"|"$/g, '');
    }
    body = md.slice(fm[0].length);
  }
  const titleMatch = body.match(/^# (.+)$/m);
  const title = titleMatch?.[1] || meta.title || '未命名文档';
  // 按 ## 分节
  const parts = body.split(/^## /m);
  const sections: Section[] = [];
  if (parts[0]) sections.push({ id: 'intro', title: '简介', content: parts[0].replace(/^# .+\n/, '') });
  for (let i = 1; i < parts.length; i++) {
    const p = parts[i];
    const nl = p.indexOf('\n');
    if (nl < 0) continue;
    const heading = p.slice(0, nl).trim();
    sections.push({ id: `s-${i}`, title: heading, content: p.slice(nl + 1) });
  }
  return { meta, sections, title };
}

export function App() {
  const [data, setData] = useState<Summary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [active, setActive] = useState<string>('intro');

  const load = async () => {
    setError(null);
    try {
      const r = await fetch('/api/summary');
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const j = (await r.json()) as Summary;
      setData(j);
    } catch (e: any) {
      setError(e?.message || String(e));
    }
  };

  useEffect(() => { load(); }, []);

  const parsed = useMemo(() => data ? parseSections(data.md) : null, [data]);

  if (error) {
    return (
      <Layout style={{ minHeight: '100vh' }}>
        <Header style={{ background: '#2563eb', color: 'white', display: 'flex', alignItems: 'center' }}>
          <Title level={3} style={{ color: 'white', margin: 0 }}>📝 文档撰写智能体</Title>
        </Header>
        <Content style={{ padding: 48 }}>
          <Alert
            type="error"
            message="无法加载文档"
            description={`${error}。请确认 CLI 已启动：node bin/writer.mjs serve --output <dir>`}
            action={<Button icon={<ReloadOutlined />} onClick={load}>重试</Button>}
          />
        </Content>
      </Layout>
    );
  }

  if (!data || !parsed) {
    return (
      <Layout style={{ minHeight: '100vh', alignItems: 'center', justifyContent: 'center' }}>
        <Spin size="large" tip="加载文档中..." />
      </Layout>
    );
  }

  const activeSection = parsed.sections.find((s) => s.id === active) || parsed.sections[0];

  return (
    <Layout style={{ minHeight: '100vh' }}>
      <Header style={{ background: '#2563eb', color: 'white', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <Space>
          <FileTextOutlined style={{ fontSize: 20 }} />
          <Title level={3} style={{ color: 'white', margin: 0 }}>文档撰写智能体</Title>
        </Space>
        <Space>
          <Tag color="success">已发布</Tag>
          <Button icon={<ReloadOutlined />} onClick={load}>刷新</Button>
        </Space>
      </Header>
      <Layout>
        <Sider width={280} style={{ background: '#fff', borderRight: '1px solid #f0f0f0' }}>
          <Card title="📋 章节导航" bordered={false} bodyStyle={{ padding: '0 12px' }}>
            <Tabs
              tabPosition="left"
              activeKey={active}
              onChange={setActive}
              items={parsed.sections.map((s) => ({
                key: s.id,
                label: <span className="text-xs">{s.title}</span>,
              }))}
            />
          </Card>
        </Sider>
        <Content style={{ padding: '32px 48px', maxWidth: 1000, margin: '0 auto', width: '100%' }}>
          <Card>
            <Space direction="vertical" size="small" style={{ marginBottom: 16 }}>
              <Title level={2} style={{ margin: 0 }}>{parsed.title}</Title>
              <Space wrap>
                {parsed.meta.topic && <Tag color="blue">主题：{parsed.meta.topic}</Tag>}
                {parsed.meta.model && <Tag color="purple">模型：{parsed.meta.model}</Tag>}
                {parsed.meta.generatedAt && <Tag color="cyan">{parsed.meta.generatedAt}</Tag>}
                <Tag icon={<PictureOutlined />}>{data.chars} chars</Tag>
              </Space>
              <Divider style={{ margin: '12px 0' }} />
            </Space>

            <Tabs
              activeKey={active}
              onChange={setActive}
              items={parsed.sections.map((s) => ({
                key: s.id,
                label: s.title,
                children: (
                  <div
                    className="doc-content"
                    dangerouslySetInnerHTML={{ __html: mdToHtml(s.content) }}
                  />
                ),
              }))}
            />
          </Card>
        </Content>
      </Layout>
    </Layout>
  );
}