/**
 * Smoke tests - clawdao-writer-agent
 *
 * 不发起真实网络请求；只验证模块加载、配置解析、图片扫描、Markdown 渲染
 */

import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';

let passed = 0;
let failed = 0;
const results = [];

function ok(name) { passed += 1; results.push({ name, status: 'pass' }); console.log(`  ✓ ${name}`); }
function fail(name, err) { failed += 1; results.push({ name, status: 'fail', err }); console.log(`  ✗ ${name}: ${err}`); }

console.log('\n🧪 clawdao-writer-agent smoke tests\n');

// 1. 模块加载
console.log('[1/6] 模块加载');
try {
  await import('../lib/writer/index.mjs');
  ok('Writer 加载');
} catch (e) { fail('Writer', e); }
try {
  await import('../lib/writer/planner.mjs');
  ok('planner 加载');
} catch (e) { fail('planner', e); }
try {
  await import('../lib/writer/sections.mjs');
  ok('sections 加载');
} catch (e) { fail('sections', e); }
try {
  await import('../lib/writer/images.mjs');
  ok('images 加载');
} catch (e) { fail('images', e); }
try {
  await import('../lib/writer/renderer.mjs');
  ok('renderer 加载');
} catch (e) { fail('renderer', e); }
try {
  await import('../lib/llm/client.mjs');
  ok('LLMClient 加载');
} catch (e) { fail('LLMClient', e); }
try {
  await import('../lib/config.mjs');
  ok('config 加载');
} catch (e) { fail('config', e); }
try {
  await import('../bin/writer.mjs');
  ok('CLI writer.mjs 加载');
} catch (e) { fail('CLI writer.mjs', e); }

// 2. 配置解析
console.log('\n[2/6] 配置解析');
try {
  const { loadDotenv, getConfig } = await import('../lib/config.mjs');
  const tmpEnv = path.join(os.tmpdir(), `.writer-test-${Date.now()}.env`);
  fs.writeFileSync(tmpEnv, 'MINIMAX_API_KEY=test_key_123\nMINIMAX_MODEL=test-model\n', 'utf8');
  const env = loadDotenv(tmpEnv);
  if (env.MINIMAX_API_KEY === 'test_key_123' && env.MINIMAX_MODEL === 'test-model') {
    ok('loadDotenv 正确解析');
  } else {
    fail('loadDotenv', `got ${JSON.stringify(env)}`);
  }
  fs.unlinkSync(tmpEnv);
} catch (e) { fail('loadDotenv', e); }

try {
  const { getConfig } = await import('../lib/config.mjs');
  const cfg = getConfig();
  if (typeof cfg.baseUrl === 'string' && cfg.baseUrl.startsWith('http')) {
    ok(`getConfig 默认 baseUrl = ${cfg.baseUrl.slice(0, 40)}`);
  } else {
    fail('getConfig baseUrl', `got ${cfg.baseUrl}`);
  }
} catch (e) { fail('getConfig', e); }

// 3. LLMClient fail-soft
console.log('\n[3/6] LLMClient fail-soft');
try {
  const { LLMClient } = await import('../lib/llm/client.mjs');
  process.env.MINIMAX_API_KEY = 'test-key';
  const client = new LLMClient();
  const cfg = client.getConfig();
  if (cfg.hasKey && cfg.keyPrefix?.includes('...')) {
    ok(`LLMClient 脱敏 key: ${cfg.keyPrefix}`);
  } else {
    fail('LLMClient key 脱敏', JSON.stringify(cfg));
  }
  // 不传 key 应该报错
  delete process.env.MINIMAX_API_KEY;
  try {
    // 通过 home dir 临时屏蔽 auth.json
    const fakeHome = path.join(os.tmpdir(), `.writer-fakehome-${Date.now()}`);
    fs.mkdirSync(path.join(fakeHome, '.clawdao'), { recursive: true });
    // 写入空 auth.json
    fs.writeFileSync(path.join(fakeHome, '.clawdao', 'auth.json'), '{}', 'utf8');
    process.env.HOME = fakeHome;
    new LLMClient();
    fail('LLMClient 无 key 应报错', '未抛错');
  } catch (e) {
    if (e.message.includes('API key')) ok('LLMClient 无 key 时抛错');
    else fail('LLMClient 无 key 错误', e.message);
  }
} catch (e) { fail('LLMClient', e); }

// 4. 图片扫描
console.log('\n[4/7] 图片扫描');
try {
  const { scanImages, embedImages } = await import('../lib/writer/images.mjs');
  const tmpDir = path.join(os.tmpdir(), `.writer-images-${Date.now()}`);
  fs.mkdirSync(tmpDir, { recursive: true });
  // 创建一些 fake 图片（最小 PNG）
  const png1 = Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, // signature
    0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52, // IHDR length + name
    0x00, 0x00, 0x04, 0x00, 0x00, 0x00, 0x02, 0x40, // 1024×576 (16:9)
    0x08, 0x06, 0x00, 0x00, 0x00,
  ]);
  const png2 = Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
    0x00, 0x00, 0x00, 0x80, 0x00, 0x00, 0x00, 0x80, // 128×128
    0x08, 0x06, 0x00, 0x00, 0x00,
  ]);
  fs.writeFileSync(path.join(tmpDir, 'cover-arch.png'), png1);
  fs.writeFileSync(path.join(tmpDir, 'icon.png'), png2);
  fs.writeFileSync(path.join(tmpDir, 'README.txt'), 'not an image');

  const images = scanImages(tmpDir);
  if (images.length === 2) ok(`scanImages  2 张图（过滤 .txt）`);
  else fail('scanImages 数量', `got ${images.length}`);

  const cover = images.find((i) => i.fileName === 'cover-arch.png');
  if (cover && cover.width === 1024 && cover.height === 576 && cover.role === 'cover') {
    ok(`cover 检测：1024×576 → role=cover`);
  } else {
    fail('cover 检测', JSON.stringify(cover));
  }

  const icon = images.find((i) => i.fileName === 'icon.png');
  if (icon && icon.width === 128 && icon.height === 128) {
    ok(`icon 检测：128×128`);
  } else {
    fail('icon 检测', JSON.stringify(icon));
  }

  // ★ 中文文件名 + embedImages 集成
  const chineseDir = path.join(os.tmpdir(), `.writer-zh-${Date.now()}`);
  fs.mkdirSync(chineseDir, { recursive: true });
  fs.writeFileSync(path.join(chineseDir, '001-第一种安装方式-测试.png'), png1);
  fs.writeFileSync(path.join(chineseDir, '中文文件名.png'), png2);
  const zhImages = scanImages(chineseDir);
  if (zhImages.length === 2) ok(`中文文件名 scanImages 识别 ${zhImages.length} 张`);
  else fail('中文文件名 scanImages', `${zhImages.length}`);
  const md = 'before\n<001-第一种安装方式-测试.png>\n<中文文件名.png>\nafter';
  const outDir = path.join(os.tmpdir(), '.writer-zh-out');
  const out = embedImages(md, zhImages, outDir);
  if (out.includes('![001-第一种安装方式-测试.png]') && out.includes('![中文文件名.png]')) {
    ok(`embedImages 中文文件名 ✓`);
  } else {
    fail('embedImages 中文文件名', out);
  }
  if (fs.readdirSync(outDir).length === 2) ok(`embedImages 拷贝中文文件 ${fs.readdirSync(outDir).length} 个`);
  else fail('embedImages 拷贝中文文件', fs.readdirSync(outDir).join(','));

  fs.rmSync(tmpDir, { recursive: true });
  fs.rmSync(chineseDir, { recursive: true });
  fs.rmSync(outDir, { recursive: true });
} catch (e) { fail('scanImages', e); }

try {
  const { scanImages } = await import('../lib/writer/images.mjs');
  const images = scanImages(path.join(os.tmpdir(), `nonexistent-${Date.now()}`));
  if (images.length === 0) ok('scanImages 不存在的目录返回空数组');
  else fail('scanImages 不存在目录', JSON.stringify(images));
} catch (e) { fail('scanImages 不存在目录', e); }

// 5. Markdown 渲染
console.log('\n[5/6] Markdown 渲染');
try {
  const { renderMarkdown, renderHtml, mdToHtml, summarize } = await import('../lib/writer/renderer.mjs');
  const md = renderMarkdown({
    title: 'Test Doc',
    topic: 'test',
    sections: [
      { id: 'ch-1', title: '一、背景', content: '这是第一章。\n\n## 1.1 子节\n\n<cover-arch.png>', imageSlots: [] },
      { id: 'ch-2', title: '二、架构', content: '第二章：<arch.png>', imageSlots: [] },
    ],
    images: [{ fileName: 'cover-arch.png', fullPath: '/tmp/cover-arch.png' }],
    imagesOutDir: path.join(os.tmpdir(), 'writer-test-out'),
    frontMatter: { title: 'Test Doc', topic: 'test' },
  });
  if (md.includes('---') && md.includes('title:') && md.includes('# Test Doc')) {
    ok('renderMarkdown 含 front-matter + H1 + 章节');
  } else {
    fail('renderMarkdown', md.slice(0, 200));
  }
} catch (e) { fail('renderMarkdown', e); }

try {
  const { mdToHtml } = await import('../lib/writer/renderer.mjs');
  const md = `# Title

## Subtitle

This is **bold** and *italic* and \`code\`.

- item 1
- item 2

1. first
2. second

> quote

\`\`\`javascript
const x = 1;
\`\`\`

![img](test.png)

[link](https://example.com)

---`;
  const html = mdToHtml(md);
  const required = ['<h1>', '<h2>', '<strong>', '<em>', '<code>', '<ul>', '<ol>', '<blockquote>', '<img', '<a href', '<hr', '<pre>'];
  const missing = required.filter((t) => !html.includes(t));
  if (missing.length === 0) ok(`mdToHtml 覆盖 12 种语法`);
  else fail('mdToHtml 覆盖', `缺失: ${missing.join(',')}`);
} catch (e) { fail('mdToHtml', e); }

try {
  const { summarize } = await import('../lib/writer/renderer.mjs');
  const sum = summarize('# H1\n## H2\n![a](b.png)\n```code```\n');
  if (sum.headings === 2 && sum.images === 1 && sum.codeBlocks === 1) {
    ok(`summarize: chars=${sum.chars} headings=${sum.headings} images=${sum.images} code=${sum.codeBlocks}`);
  } else {
    fail('summarize', JSON.stringify(sum));
  }
} catch (e) { fail('summarize', e); }

// 6. Writer 主类初始化
console.log('\n[6/7] Writer 主类');
try {
  const { Writer } = await import('../lib/writer/index.mjs');
  let threw = false;
  try { new Writer({}); } catch { threw = true; }
  if (threw) ok('Writer 拒绝空 topic');
  else fail('Writer 空 topic', '未抛错');
} catch (e) { fail('Writer', e); }

// ★ 回归测试：Writer.run() 用的 fs 必须从 node:fs 导入（之前缺失导致 'fs is not defined'）
try {
  const { Writer } = await import('../lib/writer/index.mjs');
  const fakeLLM = {
    complete: async () => ({ text: 'OK' }),
    completeWithThinking: async (opts) => {
      const sys = (opts && opts.system) || '';
      if (sys.includes('大纲')) {
        return { text: '[{\"id\":\"ch-1\",\"title\":\"占位\",\"summary\":\"\",\"targetWords\":50,\"imageSlots\":[]}]' };
      }
      return { text: '## 占位章节\n\n内容。' };
    },
  };
  const tmpOut = path.join(os.tmpdir(), 'writer-fs-test-' + Date.now());
  const w = new Writer({ topic: 'fs-test', imagesDir: '/nonexistent', llm: fakeLLM, outputDir: tmpOut });
  const doc = await w.run();
  if (doc.projectName && fs.existsSync(tmpOut + '/document.md') && fs.existsSync(tmpOut + '/document.html')) {
    ok('Writer.run() 正常执行（fs 导入修复）');
  } else {
    fail('Writer.run 失败', 'projectName=' + doc.projectName + ' md=' + fs.existsSync(tmpOut + '/document.md'));
  }
  fs.rmSync(tmpOut, { recursive: true, force: true });
} catch (e) { fail('Writer.run fs 回归', e); }

try {
  const { Writer } = await import('../lib/writer/index.mjs');
  const { slugifyProjectName, resolveOutputDir, resolveSpaceDir } = await import('../lib/writer/slug.mjs');
  // 注入假 LLM 让 planOnly 不发请求
  const fakeLLM = {
    complete: async () => { throw new Error('should not be called'); },
    completeWithThinking: async () => { throw new Error('should not be called'); },
  };
  const writer = new Writer({
    topic: '测试主题',
    imagesDir: '/nonexistent',
    llm: fakeLLM,
  });
  if (writer.topic === '测试主题' && writer.imagesDir.includes('nonexistent')) {
    ok('Writer 注入 fake llm + topic/imagesDir');
  } else {
    fail('Writer init', JSON.stringify(writer));
  }
  // ★ 新约定：默认 outputDir = <space>/outputs/<slug>-<date>/
  // space 默认 ~/ClawDao（HOME 被前面的 fakeHome 测试覆盖了，需复原）
  const expectedSpace = path.join(os.homedir(), 'ClawDao');
  if (writer.outputDir.startsWith(expectedSpace) && writer.outputDir.includes('/outputs/')) {
    ok(`Writer 默认输出路径 = ~/ClawDao/outputs/... (实际: outputs/${writer.outputDir.split('/outputs/').pop()})`);
  } else {
    fail('Writer 默认输出路径', writer.outputDir);
  }
  // ★ projectName getter
  if (writer.projectName === writer.outputDir.split('/').pop()) {
    ok('Writer.projectName getter 返回路径最后段');
  } else {
    fail('Writer.projectName', writer.projectName);
  }
  // ★ space getter
  if (writer.space === expectedSpace) {
    ok(`Writer.space getter = ~/ClawDao`);
  } else {
    fail('Writer.space', writer.space);
  }
  // ★ slugify 单元
  const cases = [
    ['Hello World', 'hello-world'],
    ['ClawDao 安装指南', 'clawdao-安装指南'],
    ['Hello/World\\Foo:Bar', 'hello-world-foo-bar'],
    ['!!!???', 'doc'],
  ];
  let slugPass = 0;
  for (const [input, want] of cases) {
    const got = slugifyProjectName(input);
    if (got === want || (want === 'doc' && got === 'doc')) slugPass++;
  }
  if (slugPass === cases.length) ok(`slugifyProjectName ${cases.length} 种输入`);
  else fail('slugifyProjectName', `${slugPass}/${cases.length}`);
  // ★ resolveOutputDir 优先级
  const cwd = process.cwd();
  const r1 = resolveOutputDir({ outputDir: '/abs/path', cwd });
  const r2 = resolveOutputDir({ projectName: 'myproj', cwd, space: '/tmp/test-space' });
  const r3 = resolveOutputDir({ topic: 'Hello World', cwd, space: '/tmp/test-space' });
  if (r1 === '/abs/path' && r2 === '/tmp/test-space/outputs/myproj' && r3.startsWith('/tmp/test-space/outputs/hello-world-')) {
    ok('resolveOutputDir 优先级 (outputDir > projectName > topic)');
  } else {
    fail('resolveOutputDir 优先级', `r1=${r1} r2=${r2} r3=${r3}`);
  }
  // ★ resolveSpaceDir 优先级
  const s1 = resolveSpaceDir({ space: '/custom/space' });
  if (s1 === '/custom/space') ok('resolveSpaceDir opts.space 最高优先');
  else fail('resolveSpaceDir opts.space', s1);
  // 环境变量覆盖
  const oldVal = process.env.CLAWDAO_HOME;
  process.env.CLAWDAO_HOME = '/env/space';
  const s2 = resolveSpaceDir({});
  if (s2 === '/env/space') ok('resolveSpaceDir $CLAWDAO_HOME');
  else fail('resolveSpaceDir $CLAWDAO_HOME', s2);
  process.env.CLAWDAO_HOME = oldVal;
} catch (e) { fail('Writer init', e); }

// 7. 容错归一化
console.log('\n[7/7] 大纲容错归一化');
try {
  const { normalizeSections } = await import('../lib/writer/planner.mjs');
  const variants = [
    ['标准', [{ id: 'ch-1', title: 'A', summary: 'x', targetWords: 400, imageSlots: [] }], 1],
    ['chapter+sections', [{ chapter: '1', title: 'A', sections: ['1.1 a', '1.2 b'] }], 1],
    ['name+desc+words', [{ name: 'A', description: 'x', words: 300 }], 1],
    ['纯字符串', ['章节一', '章节二'], 2],
    ['空', [], 0],
  ];
  let pass = 0;
  for (const [name, input, expectedLen] of variants) {
    const got = normalizeSections(input);
    if (got.length === expectedLen && got.every((s) => s.id && s.title && Number.isFinite(s.targetWords))) {
      pass += 1;
    } else {
      fail(`归一化 ${name}`, JSON.stringify(got));
    }
  }
  if (pass === variants.length) ok(`normalizeSections 5 种变体 OK`);
  else fail('normalizeSections', `${pass}/${variants.length} pass`);
} catch (e) { fail('normalizeSections', e); }

// 总结
console.log(`\n${failed === 0 ? '🎉' : '⚠️ '} ${passed} passed, ${failed} failed`);
if (failed > 0) {
  console.log('\n失败用例：');
  for (const r of results.filter((x) => x.status === 'fail')) {
    console.log(`  ✗ ${r.name}: ${r.err}`);
  }
  process.exit(1);
}