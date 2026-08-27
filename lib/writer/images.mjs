/**
 * 图片扫描 + 智能匹配
 *
 * 扫描指定目录下的所有图片（png/jpg/jpeg/webp/gif），按尺寸 + 文件名启发式推断角色：
 *   - cover:      宽高比接近 16:9 或 2:1（横版大图）
 *   - diagram:    任意尺寸，文件名含 'arch' / 'diagram' / 'flow' / 'schema'
 *   - screenshot: 文件名含 'screen' / 'shot' / 'ui' / 'preview'
 *   - illustration: 文件名含 'illust' / 'icon' / 'logo'
 *   - generic:    其它
 */

import fs from 'node:fs';
import path from 'node:path';

const IMG_RE = /\.(png|jpe?g|webp|gif|svg)$/i;

const ROLE_PATTERNS = [
  { role: 'cover', re: /(cover|hero|banner|header|background)/i },
  { role: 'diagram', re: /(arch|diagram|flow|schema|struct|topology|map|关系|架构|流程|拓扑|结构)/i },
  { role: 'screenshot', re: /(screen|shot|ui|preview|demo|gui|界面|截图|演示)/i },
  { role: 'illustration', re: /(illust|icon|logo|art|插画|图标|标志)/i },
];

const IMAGE_DIMENSIONS = {
  '.png': { magic: [0x89, 0x50, 0x4e, 0x47], offset: 16, format: 'big-endian uint32' },
  '.jpg': { magic: [0xff, 0xd8, 0xff], offset: 0, format: 'jpg' },
  '.webp': { magic: [0x52, 0x49, 0x46, 0x46], offset: 0, format: 'webp' },
};

function readUInt32BE(buf, offset) {
  return (buf[offset] << 24) | (buf[offset + 1] << 16) | (buf[offset + 2] << 8) | buf[offset + 3];
}

function readUInt32LE(buf, offset) {
  return buf[offset] | (buf[offset + 1] << 8) | (buf[offset + 2] << 16) | (buf[offset + 3] << 24);
}

function sniffDimensions(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (!IMAGE_DIMENSIONS[ext]) return null;
  const buf = fs.readFileSync(filePath);
  if (ext === '.png') {
    // PNG: 8 字节签名后是 IHDR chunk (4 字节长度 + 4 字节 'IHDR' + 4 字节宽 + 4 字节高)
    const w = readUInt32BE(buf, 16);
    const h = readUInt32BE(buf, 20);
    return { width: w, height: h };
  }
  if (ext === '.jpg') {
    let i = 2;
    while (i < buf.length) {
      if (buf[i] !== 0xff) return null;
      const marker = buf[i + 1];
      const len = (buf[i + 2] << 8) | buf[i + 3];
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        const h = (buf[i + 5] << 8) | buf[i + 6];
        const w = (buf[i + 7] << 8) | buf[i + 8];
        return { width: w, height: h };
      }
      i += 2 + len;
    }
  }
  if (ext === '.webp') {
    // VP8 / VP8L / VP8X
    if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
      const chunk = buf.toString('ascii', 12, 16);
      if (chunk === 'VP8 ') {
        const w = readUInt16LE(buf, 26) & 0x3fff;
        const h = readUInt16LE(buf, 28) & 0x3fff;
        return { width: w, height: h };
      }
      if (chunk === 'VP8L') {
        const b0 = buf[21];
        const b1 = buf[22];
        const b2 = buf[23];
        const b3 = buf[24];
        const w = 1 + (((b1 & 0x3f) << 8) | b0);
        const h = 1 + (((b3 & 0x0f) << 10) | (b2 << 2) | ((b1 & 0xc0) >> 6));
        return { width: w, height: h };
      }
      if (chunk === 'VP8X') {
        const w = 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16));
        const h = 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16));
        return { width: w, height: h };
      }
    }
  }
  return null;
}

function detectRoleFromDims(width, height) {
  if (!width || !height) return 'generic';
  const ratio = width / height;
  // 16:9 ± 0.2 → cover；正方形 0.9~1.1 → 可能 logo / icon
  if (ratio > 1.6 && ratio < 2.4) return 'cover';
  if (ratio > 0.9 && ratio < 1.1 && Math.max(width, height) < 600) return 'illustration';
  return 'generic';
}

function detectRoleFromName(fileName) {
  for (const { role, re } of ROLE_PATTERNS) {
    if (re.test(fileName)) return role;
  }
  return null;
}

/**
 * 扫描目录返回图片清单（按文件名字母序）
 * @param {string} dir
 * @returns {Array<{fileName, fullPath, role, roleHint, width, height, ratio}>}
 */
export function scanImages(dir) {
  if (!fs.existsSync(dir)) {
    return [];
  }
  const stat = fs.statSync(dir);
  if (!stat.isDirectory()) return [];

  const out = [];
  const items = fs.readdirSync(dir);
  for (const name of items) {
    if (name.startsWith('.')) continue;
    if (!IMG_RE.test(name)) continue;
    const fullPath = path.join(dir, name);
    if (!fs.statSync(fullPath).isFile()) continue;
    const dims = sniffDimensions(fullPath) || {};
    const nameRole = detectRoleFromName(name);
    const dimRole = detectRoleFromDims(dims.width, dims.height);
    const role = nameRole || dimRole || 'generic';
    out.push({
      fileName: name,
      fullPath,
      role,
      roleHint: role,
      width: dims.width || 0,
      height: dims.height || 0,
      ratio: dims.width && dims.height ? +(dims.width / dims.height).toFixed(2) : 0,
    });
  }
  out.sort((a, b) => a.fileName.localeCompare(b.fileName));
  return out;
}

/**
 * 给章节分配图片（去重）
 * @param {object} section  章节（含 imageSlots）
 * @param {Array} allImages 所有图片
 * @returns {Array} 该章节用到的图片（已用过的在 allImages 上标记）
 */
export function allocateImages(section, allImages) {
  const used = new Set();
  const result = [];
  if (!Array.isArray(section.imageSlots)) return result;
  for (const slot of section.imageSlots) {
    const found = allImages.find((img) => !used.has(img.fileName) && img.fileName === slot.fileName);
    if (found) {
      used.add(found.fileName);
      result.push({ ...found, caption: slot.caption || '', afterParagraph: slot.afterParagraph || 0 });
    }
  }
  return result;
}

/**
 * 把 Markdown 里的 <图片名> 占位符替换成实际 HTML 图片标签（相对 web/ 路径）
 * 同时把图片从原目录拷贝到输出目录
 * @param {string} markdown
 * @param {Array<{fileName, fullPath}>} images
 * @param {string} imagesOutDir 拷贝目标（绝对路径）
 * @returns {string} 替换后的 markdown
 */
export function embedImages(markdown, images, imagesOutDir) {
  if (!images?.length) return markdown;
  fs.mkdirSync(imagesOutDir, { recursive: true });
  const map = new Map(images.map((img) => [img.fileName, img]));
  return markdown.replace(/<((?:[^\s<>])+?\.(?:png|jpe?g|webp|gif|svg))>/gi, (m, fileName) => {
    const img = map.get(fileName);
    if (!img) return m; // 未识别的图片名占位符保留
    const dest = path.join(imagesOutDir, fileName);
    try {
      if (!fs.existsSync(dest)) fs.copyFileSync(img.fullPath, dest);
    } catch (e) {
      // ignore copy failure
    }
    const caption = img.caption || fileName;
    const rel = `./images/${fileName}`;
    return `![${caption}](${rel})`;
  });
}

/**
 * 把 Markdown 里残留的、未匹配的 <xxx.png> 替换成 Markdown 图片语法（指向原路径）
 * 主要给未实际复制的图片一个兜底展示
 */
export function fallbackImages(markdown, allImages) {
  return markdown.replace(/<((?:[^\s<>])+?\.(?:png|jpe?g|webp|gif|svg))>/gi, (m, fileName) => {
    const img = allImages.find((i) => i.fileName === fileName);
    if (!img) return m;
    return `![${fileName}](${img.fullPath})`;
  });
}