#!/usr/bin/env node
/**
 * CLI 入口：主题 + 图片文件夹 → 完整设计文档
 *
 * 用法：
 *   node bin/writer.mjs --topic "设计文档主题" --images ./assets
 *   node bin/writer.mjs --topic "..." --mode outline
 *   node bin/writer.mjs --topic "..." --dry-run
 *   node bin/writer.mjs serve --port 5173
 *   node bin/writer.mjs --help
 */

import fs from 'node:fs';
import path from 'node:path';
import { Writer } from '../lib/writer/index.mjs';
import { renderHtml } from '../lib/writer/renderer.mjs';

/** 简单 argv 解析（兼容 kebab-case → camelCase） */
function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next && !next.startsWith('--')) {
        out[key] = next;
        i += 1;
      } else {
        out[key] = true;
      }
    } else {
      out._.push(a);
    }
  }
  return out;
}

function help() {
  console.log(`
📝 clawdao-writer-agent · 文档撰写智能体

用法：
  node bin/writer.mjs --topic <主题> [--images <图片目录>]
  node bin/writer.mjs --topic <主题> [--project-name <项目名>]
  node bin/writer.mjs --topic <主题> [--space <Clawdao空间>] [--output <输出目录>]
  node bin/writer.mjs --topic <主题> --mode outline        仅生成大纲
  node bin/writer.mjs serve [--port 5173]                   启动 Web 预览

参数：
  --topic         必填，要撰写的主题
  --images        图片文件夹路径（默认 ./assets）
  --output        完整输出目录（最高优先，覆盖空间默认）
  --project-name  项目名，默认 <space>/outputs/<slug>-<日期>/
  --space         ClawDao 空间目录（默认 ~/Clawdao 或 $CLAWDAO_HOME）
  --model         LLM 模型（默认 MiniMax-M3）
  --mode          run（默认）| outline | dry-run
  --port          serve 模式端口（默认 5173）
  --help          显示帮助

输出路径约定：
  默认输出到 ClawDao 空间的 outputs/ 子目录：
    <space>/outputs/<projectName>/<files>
  路径优先级：--output > --project-name > topic + 日期
  空间优先级：--space > $CLAWDAO_HOME > ~/.clawdao/config.json > ~/Clawdao > cwd向上找
  例：--topic "ClawDao 安装指南" → ~/Clawdao/outputs/clawdao-安装指南-2026-08-27/

环境变量：
  MINIMAX_API_KEY     优先；未填则从 ~/.clawdao/auth.json 读 minimax-cn
  MINIMAX_BASE_URL    默认 https://api.minimaxi.com/anthropic
  MINIMAX_MODEL       默认 MiniMax-M3
  CLAWDAO_HOME        ClawDao 空间根目录（默认 ~/Clawdao）

示例：
  node bin/writer.mjs --topic "DDN Hub 产品版本发布流程" --images ./assets
  node bin/writer.mjs --topic "..." --mode outline
  node bin/writer.mjs --topic "ClawDao 安装" --project-name clawdao-install-v1
  CLAWDAO_HOME=/path/to/space node bin/writer.mjs --topic "自定义空间"
  node bin/writer.mjs serve --port 5173
`);
}

async function runWriter(args) {
  const topic = args.topic;
  if (!topic) {
    console.error('❌ --topic 必填');
    process.exit(1);
  }
  const opts = {
    topic,
    imagesDir: args.images || './assets',
    // ★ 不设默认 outputDir，让 Writer 内部走 <space>/<project-name> 推导
    projectName: args['project-name'] || args.projectName,
    outputDir: args.output || undefined,
    space: args.space || process.env.CLAWDAO_HOME,
    model: args.model || process.env.MINIMAX_MODEL || 'MiniMax-M3',
  };

  if (args.mode === 'outline') {
    const writer = new Writer(opts);
    try {
      const result = await writer.planOnly();
      console.log('\n📋 大纲生成成功：');
      console.log(`   标题: ${result.title}`);
      console.log(`   章节数: ${result.sections.length}`);
      for (const sec of result.sections) {
        console.log(`   - [${sec.id}] ${sec.title}（${sec.targetWords} 字）`);
      }
    } catch (e) {
      console.error('❌ 大纲生成失败：', e.message);
      process.exit(2);
    }
    return;
  }

  if (args.mode === 'dry-run') {
    console.log('🔍 dry-run：扫描图片 + 展示配置');
    const images = fs.existsSync(opts.imagesDir)
      ? fs.readdirSync(opts.imagesDir).filter((n) => /\.(png|jpe?g|webp|gif|svg)$/i.test(n))
      : [];
    console.log(`   topic:        ${topic}`);
    console.log(`   imagesDir:    ${path.resolve(opts.imagesDir)} (${images.length} 张)`);
    // ★ 预览真实输出路径（包含空间解析）
    const probe = new Writer({ ...opts, llm: undefined });
    console.log(`   spaceDir:     ${probe.space}`);
    console.log(`   outputDir:    ${probe.outputDir}`);
    console.log(`   projectName:  ${probe.projectName}`);
    console.log(`   model:        ${opts.model}`);
    return;
  }

  // 默认 run
  const writer = new Writer({
    ...opts,
    onProgress: ({ stage, sectionIndex, section }) => {
      const stageText = {
        'scan-images': '🔍 扫描图片',
        'scan-images:done': '✓ 图片扫描完成',
        'plan-outline': '📋 规划大纲',
        'plan-outline:done': '✓ 大纲完成',
        'write-sections': '✍️ 撰写章节',
        'write-section:start': `  → 章节 #${(sectionIndex ?? 0) + 1}: ${section?.title || ''}`,
        'write-section:done': `  ✓ 章节 #${(sectionIndex ?? 0) + 1} 完成`,
        'write-sections:done': '✓ 全部章节完成',
        'render': '🎨 渲染产物',
        'done': '🎉 完成',
      }[stage] || `  · ${stage}`;
      // 使用 \n 避免进度覆盖刷乱
      process.stdout.write(`${stageText}\n`);
    },
  });
  try {
    const doc = await writer.run();
    console.log('\n');
    console.log('🎉 文档生成成功！');
    console.log(`   ClawDao 空间:  ${doc.space}`);
    console.log(`   项目名:      ${doc.projectName || '(未识别)'}`);
    console.log(`   标题:        ${doc.title}`);
    console.log(`   章节数:      ${doc.sections.length}`);
    console.log(`   字数:        ${doc.summary.chars} chars`);
    console.log(`   图片数:      ${doc.summary.images}`);
    console.log(`   输出目录:    ${doc.paths.dir}`);
    console.log(`   Markdown:    ${doc.paths.md}`);
    console.log(`   HTML:        ${doc.paths.html}`);
    console.log(`   图片:        ${path.join(doc.paths.dir, 'images/')}`);
  } catch (e) {
    console.error('\n❌ 生成失败：', e.message);
    if (process.env.DEBUG) console.error(e.stack);
    process.exit(2);
  }
}

function startWebServer(args) {
  const port = Number(args.port || process.env.WEB_PORT || 5173);
  // 复用生成的 HTML
  const outputDir = path.resolve(args.output || './outputs');
  const htmlPath = path.join(outputDir, 'document.html');
  const mdPath = path.join(outputDir, 'document.md');

  if (!fs.existsSync(htmlPath)) {
    console.error(`❌ 未找到 ${htmlPath}。请先运行：node bin/writer.mjs --topic "..."`);
    process.exit(1);
  }

  // ESM: 用 import 导入 http
  const http = require_node_http();

  const server = http.createServer(async (req, res) => {
    const url = req.url || '/';
    if (url === '/' || url === '/index.html') {
      const html = fs.readFileSync(htmlPath, 'utf8');
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html);
      return;
    }
    if (url === '/api/summary') {
      const md = fs.readFileSync(mdPath, 'utf8');
      const titleMatch = md.match(/^# (.+)$/m);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        title: titleMatch?.[1] || '',
        md: md,
        chars: md.length,
      }));
      return;
    }
    // 图片 — 支持 /images/ 和 /assets/ 两种路径（任意子目录）
    if (url.startsWith('/images/') || url.startsWith('/assets/')) {
      const rawRel = url.slice(1); // 去掉开头的 /
      const relPath = decodeURIComponent(rawRel); // ★ 解码中文文件名
      const safeRel = relPath.replace(/\.\./g, ''); // 防目录遍历
      const p = path.join(outputDir, safeRel);
      if (fs.existsSync(p) && fs.statSync(p).isFile()) {
        const ext = path.extname(p).toLowerCase();
        const mime = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
                       '.webp': 'image/webp', '.gif': 'image/gif', '.svg': 'image/svg+xml' }[ext] || 'application/octet-stream';
        res.writeHead(200, { 'Content-Type': mime });
        res.end(fs.readFileSync(p));
        return;
      }
    }
    res.writeHead(404);
    res.end('Not Found');
  });
  server.listen(port, () => {
    console.log(`🌐 Web 预览已启动：http://localhost:${port}`);
    console.log(`   HTML 文件：${htmlPath}`);
  });
}

// ESM 环境下加载 node:http 的小封装（避免 top-level await）
function require_node_http() {
  return _httpModule;
}

// 顶层 ESM 同步初始化（避免热路径重复）
import { createServer as _createServer } from 'node:http';
const _httpModule = { createServer: _createServer };

async function main() {
  // ★ 仅当本文件是入口时才执行（被 import 进 tests 时不跑）
  const { fileURLToPath } = await import('node:url');
  const entry = process.argv[1] ? path.resolve(process.argv[1]) : null;
  const self = fileURLToPath(import.meta.url);
  if (!entry || entry !== self) return;
  const args = parseArgs(process.argv.slice(2));
  if (args.help || args.h) {
    help();
    return;
  }
  const cmd = args._[0];
  if (cmd === 'serve') {
    startWebServer(args);
    return;
  }
  await runWriter(args);
}

main().catch((e) => {
  console.error('❌ 未捕获错误：', e);
  process.exit(99);
});