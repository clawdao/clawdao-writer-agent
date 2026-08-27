/**
 * 工具函数：空间解析 + 项目名称 slug + 输出路径推导
 *
 * 新约定：所有生成文档统一放到 **ClawDao 空间目录**下的 outputs/：
 *   <ClawDao 空间>/outputs/<project-name>/<files>
 *
 * 「空间」解析优先级：
 *   1. opts.space（最高，覆盖一切）
 *   2. 环境变量 CLAWDAO_HOME
 *   3. ~/.clawdao/config.json 的 `home` 字段
 *   4. ~/ClawDao（默认 ClawDao 安装根目录）
 *   5. 从 cwd 向上递归搜索：找含 models-store.json 或 agents/ 的目录
 *      （即任何 ClawDao 项目根）
 */

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

/**
 * 从 topic 生成 ASCII 安全的项目名 slug
 * - 优先保留英文/数字 + 常见标点转 -
 * - 中文 fallback 直接保留
 * - 移除非法文件名字符
 */
export function slugifyProjectName(topic) {
  if (!topic || typeof topic !== 'string') return 'doc';
  let slug = topic
    .toLowerCase()
    .replace(/[:：]/g, '-')
    .replace(/[、，；。！？]/g, '-')
    .replace(/[（()）]/g, '')
    .replace(/[\s/\\]+/g, '-')
    .replace(/[<>:"|?*]/g, '')
    .replace(/[^a-z0-9\u4e00-\u9fff-]/g, '')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  if (!slug) slug = 'doc';
  return slug;
}

/**
 * 从 ~/.clawdao/config.json 读取 home
 * 文件结构：{ "home": "/Users/xxx/ClawDao", ... }
 */
function readClawdaoConfigHome() {
  const p = path.join(os.homedir(), '.clawdao', 'config.json');
  if (!fs.existsSync(p)) return null;
  try {
    const cfg = JSON.parse(fs.readFileSync(p, 'utf8'));
    if (typeof cfg.home === 'string' && cfg.home.trim()) return cfg.home.trim();
  } catch { /* ignore */ }
  return null;
}

/**
 * 从 cwd 向上递归搜索 ClawDao 项目根（找到含 models-store.json 或 agents/ 的目录）
 * 限向上 6 层以避免太深
 */
function findClawdaoRoot(startDir = process.cwd()) {
  let dir = path.resolve(startDir);
  const limit = 6;
  for (let i = 0; i < limit; i += 1) {
    if (fs.existsSync(path.join(dir, 'models-store.json')) ||
        fs.existsSync(path.join(dir, 'agents')) ||
        fs.existsSync(path.join(dir, 'sessions'))) {
      return dir;
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return null;
}

/**
 * 解析 ClawDao 空间目录
 * 优先级：
 *   1. opts.space（CLI 显式）
 *   2. process.env.CLAWDAO_HOME
 *   3. ~/.clawdao/config.json 的 home
 *   4. ~/Clawdao（默认安装根）
 *   5. cwd 向上找 ClawDao 项目根
 *
 * @param {object} [opts] { space?, env? }
 * @returns {string} 绝对路径（保证存在或可创建）
 */
export function resolveSpaceDir(opts = {}) {
  const env = opts.env || process.env;
  const candidates = [
    opts.space,
    env.CLAWDAO_HOME,
    readClawdaoConfigHome(),
    path.join(os.homedir(), 'ClawDao'),
    findClawdaoRoot(),
  ].filter(Boolean);

  for (const c of candidates) {
    if (typeof c === 'string' && c.trim()) {
      return path.resolve(c);
    }
  }
  // 兜底：~/Clawdao（即使不存在）
  return path.resolve(os.homedir(), 'ClawDao');
}

/**
 * 解析最终输出目录
 * 路径格式：<spaceDir>/outputs/<projectName>/<YYYY-MM-DD>/
 *
 * 优先级（outputDir 完整覆盖）：
 *   1. opts.outputDir（绝对或相对）
 *   2. opts.projectName → <spaceDir>/outputs/<projectName>/
 *   3. topic → <spaceDir>/outputs/<slug>-<日期>/
 *
 * @param {object} opts { topic, projectName, outputDir, space?, cwd? }
 * @returns {string} 绝对路径
 */
export function resolveOutputDir(opts = {}) {
  const cwd = opts.cwd || process.cwd();

  // 1. 显式 outputDir（完整路径覆盖）
  if (opts.outputDir) {
    return path.resolve(cwd, opts.outputDir);
  }

  // 2-3: 都在 ClawDao 空间内
  const spaceDir = resolveSpaceDir(opts);
  const date = new Date().toISOString().slice(0, 10); // YYYY-MM-DD

  if (opts.projectName) {
    return path.resolve(spaceDir, 'outputs', opts.projectName);
  }

  const slug = slugifyProjectName(opts.topic || 'doc');
  return path.resolve(spaceDir, 'outputs', `${slug}-${date}`);
}