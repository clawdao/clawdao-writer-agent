/**
 * 极简 Markdown → HTML 转换器（与 Node 版相同算法，便于在浏览器中复用）
 */

export function mdToHtml(md: string): string {
  const lines = md.replace(/\r\n/g, '\n').split('\n');
  const out: string[] = [];
  let i = 0;
  let inList: 'ul' | 'ol' | null = null;
  let paraBuf: string[] = [];

  const flushPara = () => {
    if (paraBuf.length) {
      out.push(`<p>${inlineMd(paraBuf.join(' '))}</p>`);
      paraBuf = [];
    }
  };
  const closeList = () => {
    if (inList) { out.push(`</${inList}>`); inList = null; }
  };

  function inlineMd(s: string): string {
    let r = escapeHtml(s);
    r = r.replace(/`([^`]+)`/g, (_m, c) => `<code>${c}</code>`);
    r = r.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    r = r.replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>');
    r = r.replace(/!\[([^\]]*)\]\(([^)]+)\)/g, (_m, alt, src) =>
      `<img src="${escapeAttr(src)}" alt="${escapeAttr(alt)}" loading="lazy" />`);
    r = r.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_m, t, u) =>
      `<a href="${escapeAttr(u)}" target="_blank" rel="noreferrer">${t}</a>`);
    return r;
  }

  while (i < lines.length) {
    const raw = lines[i];
    const line = raw.replace(/\s+$/, '');
    if (!line.trim()) { flushPara(); closeList(); i++; continue; }
    if (/^```/.test(line)) {
      flushPara(); closeList();
      const lang = line.replace(/^```/, '').trim();
      const code: string[] = [];
      i++;
      while (i < lines.length && !/^```/.test(lines[i])) { code.push(lines[i]); i++; }
      i++;
      const cls = lang ? ` class="language-${escapeAttr(lang)}"` : '';
      out.push(`<pre><code${cls}>${escapeHtml(code.join('\n'))}</code></pre>`);
      continue;
    }
    const h = line.match(/^(#{1,6})\s+(.*)$/);
    if (h) {
      flushPara(); closeList();
      const level = h[1].length;
      out.push(`<h${level}>${inlineMd(h[2])}</h${level}>`);
      i++; continue;
    }
    if (/^>\s?/.test(line)) {
      flushPara(); closeList();
      const bq: string[] = [];
      while (i < lines.length && /^>\s?/.test(lines[i])) { bq.push(lines[i].replace(/^>\s?/, '')); i++; }
      out.push(`<blockquote><p>${inlineMd(bq.join(' '))}</p></blockquote>`);
      continue;
    }
    if (/^[-*_]{3,}\s*$/.test(line)) { flushPara(); closeList(); out.push('<hr />'); i++; continue; }
    if (/^[-*+]\s+/.test(line)) {
      flushPara();
      if (inList !== 'ul') { closeList(); inList = 'ul'; out.push('<ul>'); }
      out.push(`<li>${inlineMd(line.replace(/^[-*+]\s+/, ''))}</li>`);
      i++; continue;
    }
    if (/^\d+\.\s+/.test(line)) {
      flushPara();
      if (inList !== 'ol') { closeList(); inList = 'ol'; out.push('<ol>'); }
      out.push(`<li>${inlineMd(line.replace(/^\d+\.\s+/, ''))}</li>`);
      i++; continue;
    }
    closeList();
    paraBuf.push(line);
    i++;
  }
  flushPara(); closeList();
  return out.join('\n');
}

function escapeHtml(s = '') {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
function escapeAttr(s = '') {
  return escapeHtml(s).replace(/"/g, '&quot;');
}