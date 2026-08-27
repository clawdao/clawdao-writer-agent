/**
 * anthropic-messages 协议客户端 — 兼容 MiniMax-M3、MiniMax-M2.7 等模型
 *
 * 端点：POST {baseUrl}/v1/messages
 * 鉴权：Authorization: Bearer <apiKey>  或  x-api-key: <apiKey>
 * 响应：{ content: [{type: "text", text: "..."}], stop_reason, usage, ... }
 */

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const DEFAULT_BASE_URL = 'https://api.minimaxi.com/anthropic';
const DEFAULT_MODEL = 'MiniMax-M3';

function readDotenv(envPath) {
  if (!fs.existsSync(envPath)) return {};
  const text = fs.readFileSync(envPath, 'utf8');
  const out = {};
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const idx = trimmed.indexOf('=');
    if (idx < 0) continue;
    const key = trimmed.slice(0, idx).trim();
    let value = trimmed.slice(idx + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    out[key] = value;
  }
  return out;
}

function loadAuthJsonKey(provider = 'minimax-cn') {
  const authPath = path.join(os.homedir(), '.clawdao', 'auth.json');
  if (!fs.existsSync(authPath)) return null;
  try {
    const data = JSON.parse(fs.readFileSync(authPath, 'utf8'));
    const entry = data?.[provider];
    if (entry && typeof entry === 'object' && entry.key) return entry.key;
    if (typeof entry === 'string') return entry;
  } catch { /* ignore */ }
  return null;
}

export class LLMClient {
  /**
   * @param {object} opts
   *   baseUrl   {string}  default: process.env.MINIMAX_BASE_URL || DEFAULT_BASE_URL
   *   apiKey    {string}  default: env -> ~/.clawdao/auth.json -> error
   *   model     {string}  default: process.env.MINIMAX_MODEL || DEFAULT_MODEL
   *   timeoutMs {number}  default 180000 (3 min for big docs)
   *   envPath   {string}  .env 路径（默认 cwd/.env）
   */
  constructor(opts = {}) {
    const env = readDotenv(opts.envPath || path.join(process.cwd(), '.env'));
    const envKey = opts.apiKey || env.MINIMAX_API_KEY || process.env.MINIMAX_API_KEY;
    const authKey = envKey ? null : loadAuthJsonKey('minimax-cn');
    const finalKey = envKey || authKey;
    if (!finalKey) {
      throw new Error(
        '未找到 MiniMax API key。请：\n' +
          '  1. 设置环境变量 MINIMAX_API_KEY，或\n' +
          '  2. 在 .env 里写 MINIMAX_API_KEY=xxx，或\n' +
          '  3. 登录 ClawDao 让 ~/.clawdao/auth.json 写入 key'
      );
    }
    this.baseUrl = (opts.baseUrl || env.MINIMAX_BASE_URL || process.env.MINIMAX_BASE_URL || DEFAULT_BASE_URL).replace(/\/+$/, '');
    this.apiKey = finalKey;
    this.model = opts.model || env.MINIMAX_MODEL || process.env.MINIMAX_MODEL || DEFAULT_MODEL;
    this.timeoutMs = opts.timeoutMs ?? 180000;
    this.maxRetries = opts.maxRetries ?? 2;
  }

  getConfig() {
    return {
      baseUrl: this.baseUrl,
      model: this.model,
      hasKey: Boolean(this.apiKey),
      keyPrefix: this.apiKey ? `${this.apiKey.slice(0, 6)}...${this.apiKey.slice(-4)}` : null,
      timeoutMs: this.timeoutMs,
    };
  }

  /**
   * 一次性调用，返回 assistant 文本
   * @param {object} opts
   *   system      {string}
   *   messages    {Array<{role, content}>}
   *   maxTokens   {number}  default 8192
   *   temperature {number}  default 0.7
   *   thinking    {object}  { type: "enabled", budget_tokens: number } — MiniMax-M3 支持
   */
  async complete({
    system,
    messages,
    maxTokens = 8192,
    temperature = 0.7,
    thinking,
  } = {}) {
    const url = `${this.baseUrl}/v1/messages`;
    const body = {
      model: this.model,
      max_tokens: maxTokens,
      temperature,
      messages: messages || [],
    };
    if (system) body.system = system;
    if (thinking && typeof thinking === 'object') {
      body.thinking = thinking;
      // MiniMax-M3 在 thinking 模式下建议 temperature=1
      if (thinking.type === 'enabled') body.temperature = 1;
    }

    let lastErr;
    for (let attempt = 0; attempt <= this.maxRetries; attempt += 1) {
      try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), this.timeoutMs);
        const res = await fetch(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${this.apiKey}`,
            'anthropic-version': '2023-06-01',
          },
          body: JSON.stringify(body),
          signal: ctrl.signal,
        });
        clearTimeout(timer);
        const text = await res.text();
        if (!res.ok) {
          lastErr = new Error(`LLM HTTP ${res.status}: ${text.slice(0, 400)}`);
          if (res.status >= 400 && res.status < 500 && res.status !== 429) {
            throw lastErr; // 不重试 4xx（429 是限流）
          }
          continue;
        }
        const data = JSON.parse(text);
        const content = (data.content || [])
          .filter((b) => b.type === 'text')
          .map((b) => b.text)
          .join('');
        return {
          text: content,
          usage: data.usage,
          stopReason: data.stop_reason,
          raw: data,
        };
      } catch (e) {
        lastErr = e;
        if (e.name === 'AbortError') lastErr = new Error(`LLM timeout after ${this.timeoutMs}ms`);
      }
    }
    throw lastErr;
  }

  /**
   * 带思考的完整调用（适合 M3）。自动剥离 <think>...</think> 块（保留主文本）
   */
  async completeWithThinking(opts) {
    const result = await this.complete({
      ...opts,
      thinking: { type: 'enabled', budget_tokens: opts?.thinkingBudget || 8192 },
    });
    return {
      ...result,
      text: stripThinkBlocks(result.text),
    };
  }
}

/** 移除 <think>...</think> 块（含换行） */
export function stripThinkBlocks(s) {
  if (!s) return s;
  return s.replace(/<think>[\s\S]*?<\/think>/g, '').trim();
}