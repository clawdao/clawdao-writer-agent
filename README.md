# clawdao-writer-agent · 文档撰写智能体

> 一键生成完整设计文档：给定**主题** + **图片文件夹**，自动撰写带有图片引用的 Markdown / HTML 文档，并可选启动 React + Tailwind + Ant Design 预览界面。

![node](https://img.shields.io/badge/node-%3E%3D18-blue) ![license](https://img.shields.io/badge/license-MIT-green)

## ✨ 功能特性

| 能力 | 说明 |
| --- | --- |
| 📝 **主题驱动撰写** | 给定一个主题，自动生成完整结构（背景 / 目标 / 架构 / 模块 / API / 部署 / FAQ 等） |
| 🖼️ **图片感知** | 扫描指定文件夹中的图片，按尺寸/类型智能匹配文档章节（封面、架构图、截图、图示） |
| 🤖 **多模型支持** | 默认使用 `MiniMax-M3`（思考型），可切换 `MiniMax-M2.7` 等 anthropic-messages 模型 |
| 🎨 **可选前端预览** | React + Tailwind + Ant Design 单页 Web 预览，支持导出 PDF（可选） |
| 🔌 **可插拔** | `lib/writer/` 暴露三个核心函数：`planOutline`、`writeSections`、`embedImages` |
| 🔒 **私钥安全** | `.env` 加载；`auth.json` 自动注入；输出/产物在 `outputs/` |

## 🔐 凭证配置

```bash
# 方式 A：从 ~/.clawdao/auth.json 读取（推荐）
ls ~/.clawdao/auth.json
#   {"minimax-cn": {"key": "eyJhbGc..."}, ...}

# 方式 B：手动 .env
echo "MINIMAX_API_KEY=eyJhbGc..." > .env
echo "MINIMAX_BASE_URL=https://api.minimaxi.com/anthropic" >> .env
echo "MINIMAX_MODEL=MiniMax-M3" >> .env
chmod 600 .env
```

## 📂 输出路径约定（ClawDao 空间）

生成的所有文档统一放到 **ClawDao 空间**下的 `outputs/` 子目录：

```
<ClawDao空间>/outputs/<项目名>/document.{md,html}
```

**空间解析优先级**：

| 优先级 | 来源 | 说明 |
|---|---|---|
| 1 | `--space <path>` | CLI 临时覆盖 |
| 2 | `$CLAWDAO_HOME` 环境变量 | 适合 CI / 部署切换 |
| 3 | `~/.clawdao/config.json` 的 `home` | 全局用户配置 |
| 4 | `~/ClawDao` | 默认安装根 |
| 5 | 从 cwd 向上找 | 自动检测 ClawDao 项目根（找 `models-store.json`） |

**项目路径优先级**：

| 优先级 | 来源 | 路径 |
|---|---|---|
| 1 | `--output <path>` | 完全覆盖 |
| 2 | `--project-name <name>` | `<space>/outputs/<name>/` |
| 3 | topic 推导 | `<space>/outputs/<slug>-<日期>/` |

示例：
```bash
# 默认：自动找 ClawDao 空间 → ~/ClawDao/outputs/<topic>-<日期>/
node bin/writer.mjs --topic "ClawDao 龙虾岛安装指南"

# 指定项目名
node bin/writer.mjs --topic "..." --project-name clawdao-install-v1

# 切换空间（多 ClawDao 实例 / CI）
CLAWDAO_HOME=/data/clawdao-prod node bin/writer.mjs --topic "..."

# 完全自定义输出位置
node bin/writer.mjs --topic "..." --output /tmp/test-output
```

## 🚀 快速开始

```bash
# 1. 安装
node --version  # >= 18
npm install     # 可选，仅用于 npm scripts 标记

# 2. CLI：主题 + 图片目录
node bin/writer.mjs --topic "设计文档撰写智能体的架构与实现" --images ./assets

# 3. CLI：仅生成大纲
node bin/writer.mjs --topic "..." --mode outline

# 4. CLI：启动 Web 预览
node bin/writer.mjs serve --port 5173
#   浏览器打开 http://localhost:5173
```

## 💻 使用示例（作为模块）

```js
import { Writer } from './lib/writer/index.mjs';

// 默认输出到 ClawDao 空间：<space>/outputs/<projectName>/<YYYY-MM-DD>/
// 空间优先级：opts.space > $CLAWDAO_HOME > ~/.clawdao/config.json > ~/Clawdao > cwd向上找
// 路径优先级：opts.outputDir > opts.projectName > topic + 日期
const writer = new Writer({
  topic: 'DDN Hub 产品版本发布流程设计',
  imagesDir: './assets',
  // 切换空间：
  // space: '/custom/clawdao/path',
  // 显式指定项目名：
  // projectName: 'product-version-flow-v1',
  // 显式指定完整目录：
  // outputDir: '/tmp/anywhere',
});

const doc = await writer.run();
// doc = {
//   title, outline,
//   sections: [{heading, content, images}],
//   markdown, html,
//   projectName,       // 项目名
//   space,             // ClawDao 空间根
//   summary,           // { chars, lines, headings, images, codeBlocks }
//   paths: { md, html, dir }
// }
console.log(doc.markdown);
```

## 🌐 可选 React + Tailwind + Antd 前端预览

Node 内置 serve 已足够日常使用；如需更精美的侧边栏导航 + Tab 切换效果，可启动 React 前端：

```bash
# 1. 安装 web 依赖
cd web && npm install && cd ..

# 2. 起 CLI serve（默认 5173）
node bin/writer.mjs serve --port 5173 --output ./outputs/your-doc

# 3. 起 React 前端（另开终端，默认 http://localhost:5174）
cd web && npm run dev
#   浏览器打开 http://localhost:5174
```

前端提供：
- 🗂 左侧章节导航（antd Tabs）
- 🏷 顶部标签（主题 / 模型 / 时间 / 字数）
- 📋 文章区用 Tailwind 渲染
- 🔄 一键刷新

## 📁 目录结构

```
.
├── bin/
│   └── writer.mjs         CLI 主入口（主题 + 图片 → 完整撰写）
├── lib/
│   ├── writer/
│   │   ├── index.mjs      Writer 主类
│   │   ├── planner.mjs    文档大纲规划
│   │   ├── sections.mjs    章节内容生成
│   │   ├── images.mjs     图片扫描 / 智能嵌入
│   │   └── renderer.mjs   Markdown / HTML 渲染
│   ├── llm/
│   │   ├── client.mjs     anthropic-messages 客户端（兼容 MiniMax-M3）
│   │   └── prompts.mjs    撰写 / 规划 prompt 模板
│   └── config.mjs         配置加载（.env + auth.json）
├── web/
│   ├── index.html         React + Tailwind + Ant Design 入口
│   ├── src/
│   │   ├── main.tsx
│   │   ├── App.tsx
│   │   └── components/    DocumentViewer / TopicForm / PreviewPane
│   └── package.json
├── outputs/               运行产物：默认输出到 ClawDao 空间（<space>/outputs/<项目名>-<日期>/）
├── tests/
│   └── smoke.mjs          单元测试
├── .env.example
├── .gitignore
└── README.md
```

## ⚖️ 许可

MIT