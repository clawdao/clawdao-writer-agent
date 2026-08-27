/**
 * 章节内容生成
 *
 * 输入：章节元数据 + 主题 + 全部大纲 + 全部图片
 * 输出：章节 Markdown 内容（包含 <图片名> 占位符）
 */

import { SECTION_PROMPT } from '../llm/prompts.mjs';

/**
 * @param {object} opts
 *   llm {LLMClient}
 *   topic {string}
 *   outlineSections {Array}
 *   section {object}
 *   images {Array}
 *   onProgress {Function}  (sectionIdx, section, partial) => void
 */
export async function writeSection({
  llm,
  topic,
  outlineSections,
  section,
  images,
  onProgress,
  sectionIndex = 0,
}) {
  if (onProgress) onProgress({ stage: 'write-section:start', section, sectionIndex });

  const prompt = SECTION_PROMPT({
    topic,
    outlineJson: outlineSections,
    section,
    allImages: images.map((img) => ({
      fileName: img.fileName,
      width: img.width,
      height: img.height,
      roleHint: img.role,
    })),
  });

  const res = await llm.completeWithThinking({
    system: '你是一位资深中文技术文档作者，写作风格简洁、结构清晰、信息密度高。',
    messages: [{ role: 'user', content: prompt }],
    maxTokens: 8192,
    thinkingBudget: 4096,
  });

  if (onProgress) onProgress({ stage: 'write-section:done', section, sectionIndex, text: res.text, usage: res.usage });

  return res.text;
}

/**
 * 批量生成所有章节（按顺序，可并发度=1，因为 LLM 单连接更快）
 */
export async function writeAllSections({ llm, topic, sections, images, onProgress }) {
  const out = [];
  for (let i = 0; i < sections.length; i += 1) {
    const section = sections[i];
    const text = await writeSection({
      llm,
      topic,
      outlineSections: sections,
      section,
      images,
      sectionIndex: i,
      onProgress,
    });
    out.push({ ...section, content: text });
  }
  return out;
}