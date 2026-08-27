/**
 * 文档大纲规划
 *
 * 输入：主题 + 图片清单
 * 输出：{ title, sections: [...] }
 */

import { OUTLINE_PROMPT, TITLE_PROMPT } from '../llm/prompts.mjs';

/** 从模型输出中提取 JSON（容忍 ```json 包裹或前后有废话） */
function extractJson(text) {
  if (!text) return null;
  // 1) 整段是 JSON
  try {
    return JSON.parse(text);
  } catch { /* continue */ }
  // 2) ```json ... ``` 块
  const m = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (m) {
    try {
      return JSON.parse(m[1]);
    } catch { /* continue */ }
  }
  // 3) 第一个 [ 或 { 到最后一个 ] 或 }
  const firstArr = text.indexOf('[');
  const firstObj = text.indexOf('{');
  const start = Math.min(
    ...[firstArr, firstObj].filter((i) => i >= 0)
  );
  const lastArr = text.lastIndexOf(']');
  const lastObj = text.lastIndexOf('}');
  const end = Math.max(lastArr, lastObj);
  if (start >= 0 && end > start) {
    try {
      return JSON.parse(text.slice(start, end + 1));
    } catch { /* continue */ }
  }
  return null;
}

/**
 * 归一化章节列表——容错不同模型输出风格
 *
 * 支持的输入变体：
 *   标准：[{id, title, summary, targetWords, imageSlots}]
 *   变体 A：[{chapter, title, sections: ["1.1 ...", "1.2 ..."]}]  → 抽取 sections 作为 1.1/1.2 子节、合并为单节
 *   变体 B：[{name, description, words, images}]
 *   变体 C：字符串数组 ['ch1', 'ch2']
 */
export function normalizeSections(input) {
  if (!Array.isArray(input) || input.length === 0) return [];
  return input.map((s, i) => {
    if (typeof s === 'string') {
      return {
        id: `ch-${i + 1}`,
        title: s,
        summary: '',
        targetWords: 400,
        imageSlots: [],
      };
    }
    // 容错字段名
    const id = s.id || s.chapter || `ch-${i + 1}`;
    const title = s.title || s.name || s.heading || `第 ${i + 1} 节`;
    let summary = s.summary || s.description || s.desc || s.abstract || '';
    // 变体 A：sections 是子节数组 → 拼成 summary
    if (!summary && Array.isArray(s.sections)) {
      summary = s.sections.map((sub) => (typeof sub === 'string' ? sub : sub.title || sub.name || '')).filter(Boolean).join('；');
    }
    const targetWords = Number.isFinite(s.targetWords) ? s.targetWords
      : Number.isFinite(s.words) ? s.words
      : Number.isFinite(s.wordCount) ? s.wordCount
      : 400;
    const imageSlots = Array.isArray(s.imageSlots) ? s.imageSlots
      : Array.isArray(s.images) ? s.images
      : [];
    // 归一化 imageSlot 字段
    const normImageSlots = imageSlots.map((slot) => ({
      fileName: slot.fileName || slot.name || slot.image || '',
      caption: slot.caption || slot.description || '',
      afterParagraph: Number.isFinite(slot.afterParagraph) ? slot.afterParagraph : 0,
    })).filter((s) => s.fileName);
    return { id: String(id), title, summary, targetWords, imageSlots: normImageSlots };
  });
}

/**
 * 规划大纲
 * @param {object} opts
 *   llm {LLMClient}
 *   topic {string}
 *   images {Array}
 * @returns {Promise<{title, sections}>}
 */
export async function planOutline({ llm, topic, images }) {
  const imageHints = images.map((img) => ({
    fileName: img.fileName,
    roleHint: img.role,
    width: img.width,
    height: img.height,
  }));
  const prompt = OUTLINE_PROMPT(topic, imageHints);

  // 第一次：拿大纲（用思考模式保证结构化输出）
  const outlineRes = await llm.completeWithThinking({
    system: '你是一位资深软件架构师，擅长用 JSON 输出结构化大纲。',
    messages: [{ role: 'user', content: prompt }],
    maxTokens: 6000,
    thinkingBudget: 4096,
  });

  let sections = extractJson(outlineRes.text);
  if (!Array.isArray(sections) || sections.length === 0) {
    throw new Error(
      `大纲解析失败：模型未输出合法 JSON 数组。原始输出（前 400 字）：\n${outlineRes.text?.slice(0, 400) || '(空)'}`
    );
  }
  // ★ 归一化：容错 chapter/name/words/images 等变体
  sections = normalizeSections(sections);

  // 第二次：拿标题
  let title = topic;
  try {
    const titleRes = await llm.complete({
      system: '你是文档标题撰写助手。',
      messages: [{ role: 'user', content: TITLE_PROMPT(topic, sections) }],
      maxTokens: 200,
      temperature: 0.6,
    });
    const candidate = (titleRes.text || '').trim().replace(/^["'`「]|["'`」]$/g, '').split('\n')[0];
    if (candidate && candidate.length <= 60) title = candidate;
  } catch (e) {
    // 用 topic 兜底
  }

  return { title, sections };
}