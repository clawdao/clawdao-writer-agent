/**
 * Markdown / HTML 渲染器
 *
 * 不引入第三方库（marked / markdown-it）以减少依赖。
 * 提供：组装完整 markdown / html / front-matter / 摘要统计
 */

import { embedImages } from './images.mjs';
import path from 'node:path';

/**
 * 把 sections 数组组装成完整 Markdown
 * @param {object} opts
 *   title {string}
 *   topic {string}
 *   sections {Array<{title, content}>}
 *   images {Array<{fileName, fullPath}>}  用于替换占位符
 *   imagesOutDir {string}  拷贝目标
 *   frontMatter {object}  YAML front-matter
 */
export function renderMarkdown({
  title,
  topic,
  sections,
  images,
  imagesOutDir,
  frontMatter,
}) {
  const fm = renderFrontMatter(frontMatter || {
    title,
    topic,
    generator: 'clawdao-writer-agent',
    generatedAt: new Date().toISOString(),
  });

  const body = sections
    .map((s, i) => {
      const embedded = embedImages(s.content || '', images, imagesOutDir);
      return `## ${s.title}\n\n${embedded.trim()}\n`;
    })
    .join('\n---\n\n');

  return `${fm}# ${title}\n\n${body}`;
}

/**
 * YAML front-matter
 */
export function renderFrontMatter(obj) {
  const lines = ['---'];
  for (const [k, v] of Object.entries(obj)) {
    if (v == null) continue;
    if (typeof v === 'string' && /[:#\n]/.test(v)) {
      lines.push(`${k}: ${JSON.stringify(v)}`);
    } else {
      lines.push(`${k}: ${v}`);
    }
  }
  lines.push('---\n');
  return lines.join('\n');
}

/**
 * Markdown → HTML（最小化实现，够用即可）
 * - # / ## / ### 标题
 * - **bold** / *italic* / `code`
 * - > blockquote
 * - - / * / + 列表
 * - 1. 2. 3. 有序列表
 * - ``` code fence
 * - [text](url) 链接
 * - ![alt](src) 图片
 * - --- 分割线
 * - 段落
 */
export function mdToHtml(md = '') {
  const lines = md.replace(/\r\n/g, '\n').split('\n');
  const out = [];
  let i = 0;
  let inList = null; // 'ul' | 'ol' | null
  let paraBuf = [];

  const flushPara = () => {
    if (paraBuf.length) {
      out.push(`<p>${inline(paraBuf.join(' '))}</p>`);
      paraBuf = [];
    }
  };
  const closeList = () => {
    if (inList) {
      out.push(`</${inList}>`);
      inList = null;
    }
  };

  function inline(s) {
    let r = escapeHtml(s);
    // inline code
    r = r.replace(/`([^`]+)`/g, (_, c) => `<code>${c}</code>`);
    // bold
    r = r.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    // italic
    r = r.replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>');
    // images ![alt](src)
    r = r.replace(/!\[([^\]]*)\]\(([^)]+)\)/g, (_, alt, src) =>
      `<img src="${escapeAttr(src)}" alt="${escapeAttr(alt)}" loading="lazy" />`);
    // links
    r = r.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, t, u) =>
      `<a href="${escapeAttr(u)}">${t}</a>`);
    return r;
  }

  while (i < lines.length) {
    const raw = lines[i];
    const line = raw.replace(/\s+$/, '');

    if (!line.trim()) {
      flushPara();
      closeList();
      i += 1;
      continue;
    }

    // 代码块
    if (/^```/.test(line)) {
      flushPara();
      closeList();
      const lang = line.replace(/^```/, '').trim();
      const code = [];
      i += 1;
      while (i < lines.length && !/^```/.test(lines[i])) {
        code.push(lines[i]);
        i += 1;
      }
      i += 1; // skip closing ```
      const cls = lang ? ` class="language-${escapeAttr(lang)}"` : '';
      out.push(`<pre><code${cls}>${escapeHtml(code.join('\n'))}</code></pre>`);
      continue;
    }

    // 标题
    const h = line.match(/^(#{1,6})\s+(.*)$/);
    if (h) {
      flushPara();
      closeList();
      const level = h[1].length;
      out.push(`<h${level}>${inline(h[2])}</h${level}>`);
      i += 1;
      continue;
    }

    // blockquote
    if (/^>\s?/.test(line)) {
      flushPara();
      closeList();
      const bq = [];
      while (i < lines.length && /^>\s?/.test(lines[i])) {
        bq.push(lines[i].replace(/^>\s?/, ''));
        i += 1;
      }
      out.push(`<blockquote><p>${inline(bq.join(' '))}</p></blockquote>`);
      continue;
    }

    // 分隔线
    if (/^[-*_]{3,}\s*$/.test(line)) {
      flushPara();
      closeList();
      out.push('<hr />');
      i += 1;
      continue;
    }

    // 无序列表
    if (/^[-*+]\s+/.test(line)) {
      flushPara();
      if (inList !== 'ul') {
        closeList();
        inList = 'ul';
        out.push('<ul>');
      }
      out.push(`<li>${inline(line.replace(/^[-*+]\s+/, ''))}</li>`);
      i += 1;
      continue;
    }

    // 有序列表
    if (/^\d+\.\s+/.test(line)) {
      flushPara();
      if (inList !== 'ol') {
        closeList();
        inList = 'ol';
        out.push('<ol>');
      }
      out.push(`<li>${inline(line.replace(/^\d+\.\s+/, ''))}</li>`);
      i += 1;
      continue;
    }

    // 普通段落
    closeList();
    paraBuf.push(line);
    i += 1;
  }

  flushPara();
  closeList();
  return out.join('\n');
}

function escapeHtml(s = '') {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}
function escapeAttr(s = '') {
  return escapeHtml(s).replace(/"/g, '&quot;');
}

/**
 * 完整 HTML 文档（带样式）
 */
export function renderHtml({ title, markdown, sections }) {
  const body = mdToHtml(markdown);
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${escapeHtml(title)}</title>
  <style>
    body { font-family: -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif;
           max-width: 860px; margin: 40px auto; padding: 0 20px;
           color: #1f2328; line-height: 1.7; }
    h1, h2, h3 { color: #0969da; }
    h1 { font-size: 2em; border-bottom: 1px solid #d0d7de; padding-bottom: 8px; }
    h2 { font-size: 1.5em; margin-top: 2em; border-bottom: 1px solid #eaeef2; padding-bottom: 4px; }
    blockquote { border-left: 4px solid #d0d7de; padding: 4px 12px; color: #57606a; background: #f6f8fa; margin: 1em 0; }
    code { background: #f6f8fa; padding: 2px 6px; border-radius: 3px; font-size: 0.9em; }
    pre { background: #f6f8fa; padding: 12px; border-radius: 6px; overflow-x: auto; }
    pre code { background: transparent; padding: 0; }
    img { max-width: 100%; height: auto; border-radius: 6px; margin: 12px 0; }
    hr { border: 0; border-top: 1px solid #d0d7de; margin: 2em 0; }
    .meta { color: #57606a; font-size: 0.9em; margin-bottom: 2em; }
  </style>
</head>
<body>
${body}
</body>
</html>`;
}

/**
 * 简单的文档统计
 */
export function summarize(markdown) {
  const chars = markdown.length;
  const lines = markdown.split('\n').length;
  const headings = (markdown.match(/^#{1,6}\s+/gm) || []).length;
  const images = (markdown.match(/!\[/g) || []).length;
  const codeBlocks = (markdown.match(/```/g) || []).length / 2;
  return { chars, lines, headings, images, codeBlocks: Math.floor(codeBlocks) };
}