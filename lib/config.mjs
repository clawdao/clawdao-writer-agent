/**
 * 配置加载
 *
 * 优先级：
 *   1. CLI 参数 / 调用方传入
 *   2. 环境变量（process.env）
 *   3. .env 文件
 *   4. ~/.clawdao/auth.json
 */

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

export function loadDotenv(envPath) {
  const p = envPath || path.join(process.cwd(), '.env');
  if (!fs.existsSync(p)) return {};
  const text = fs.readFileSync(p, 'utf8');
  const out = {};
  for (const line of text.split('\n')) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    const i = t.indexOf('=');
    if (i < 0) continue;
    const k = t.slice(0, i).trim();
    let v = t.slice(i + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
      v = v.slice(1, -1);
    }
    out[k] = v;
  }
  return out;
}

export function loadAuthJson(provider = 'minimax-cn') {
  const p = path.join(os.homedir(), '.clawdao', 'auth.json');
  if (!fs.existsSync(p)) return null;
  try {
    const data = JSON.parse(fs.readFileSync(p, 'utf8'));
    const entry = data?.[provider];
    if (entry && typeof entry === 'object' && entry.key) return entry.key;
    if (typeof entry === 'string') return entry;
  } catch { /* ignore */ }
  return null;
}

export function getApiKey() {
  return process.env.MINIMAX_API_KEY
      || loadDotenv().MINIMAX_API_KEY
      || loadAuthJson('minimax-cn')
      || null;
}

export function getConfig() {
  const env = loadDotenv();
  return {
    apiKey: getApiKey(),
    baseUrl: env.MINIMAX_BASE_URL || process.env.MINIMAX_BASE_URL || 'https://api.minimaxi.com/anthropic',
    model: env.MINIMAX_MODEL || process.env.MINIMAX_MODEL || 'MiniMax-M3',
    author: env.WRITER_AUTHOR || 'clawdao-writer-agent',
    version: env.WRITER_VERSION || '1.0.0',
    webPort: Number(env.WEB_PORT || process.env.WEB_PORT || 5173),
    // ★ 默认空串（不覆写）；Writer.resolveOutputDir 会推导 <ClawDao 空间>/outputs/<项目名>/
    outputDir: env.OUTPUT_DIR || '',
    // ★ ClawDao 空间根目录（CLI 也支持 CLAWDAO_HOME 环境变量）
    clawdaoHome: env.CLAWDAO_HOME || '',
  };
}