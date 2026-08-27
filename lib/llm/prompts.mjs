/**
 * 撰写智能体用的 prompt 模板
 */

/**
 * 大纲规划 prompt — 输入主题 + 图片清单，输出 JSON 大纲
 */
export const OUTLINE_PROMPT = (topic, imageHints = []) => `你是一位资深软件架构师 / 技术文档作者。请根据下面的主题，规划一篇**完整的中文设计文档**的大纲。

## 主题
${topic}

## 可用图片（按文件名排序）
${imageHints.length ? imageHints.map((h, i) => `${i + 1}. ${h.fileName}（${h.roleHint || '通用'}）`).join('\n') : '（无）'}

## 严格要求的 schema（不要省略任何字段）
每个章节对象必须包含这 5 个字段：
- id      字符串，如 "ch-1"
- title   字符串，中文标题
- summary 字符串，本章要写什么的 1-2 句描述
- targetWords 数字，300-600
- imageSlots 数组（可为空 []），每项：{fileName, caption, afterParagraph}

## 输出格式（这是唯一允许的格式）
请严格输出下面这种 JSON 数组（前后不要任何多余文字、不要包 \`\`\` 块）：

[
  {
    "id": "ch-1",
    "title": "背景与目标",
    "summary": "为什么要做这件事、目标是什么。",
    "targetWords": 400,
    "imageSlots": []
  },
  {
    "id": "ch-2",
    "title": "目标用户与典型用例",
    "summary": "面向谁使用、典型场景。",
    "targetWords": 400,
    "imageSlots": []
  }
]

## 约束
1. 章节数 5-9 节，覆盖以下维度（可裁剪）：
   - 背景与目标（为什么做）
   - 用户场景 / Use Case
   - 架构设计
   - 核心模块与数据流
   - 关键 API / 接口设计
   - 部署 / 运维 / 监控
   - 风险与权衡
   - 后续 Roadmap / FAQ
2. 每节 targetWords 在 300-600 之间
3. imageSlots 中每个 fileName 必须从上面的"可用图片"清单中选（可为空）
4. 输出的必须是合法 JSON 数组，不要注释、不要 markdown

只输出 JSON 数组本体。`;

/**
 * 章节撰写 prompt — 输入主题 + 大纲 + 当前章节信息 + 图片信息
 */
export const SECTION_PROMPT = ({
  topic,
  outlineJson,
  section,
  allImages,
}) => `你是资深中文技术作者，正在写一篇关于"${topic}"的设计文档。

## 全文大纲（用于保持连贯）
\`\`\`json
${JSON.stringify(outlineJson, null, 2)}
\`\`\`

## 当前要写的章节
\`\`\`json
${JSON.stringify(section, null, 2)}
\`\`\`

## 全部图片清单（含尺寸、可能的用途）
${allImages.map((img) => `- ${img.fileName}: ${img.width}×${img.height}, ${img.roleHint || '通用'}`).join('\n')}

## 要求
1. **Markdown 格式**，H1（#）到 H3（###），正文段落、列表、代码块、引用都可用
2. **目标字数**: ${section.targetWords || 400} 字 ±100 字
3. **风格**：技术专业但不晦涩，关键术语首次出现给出简短解释
4. **代码 / 表格**：必要时给示例（伪代码或 TypeScript）
5. **图片引用**：使用 \`<图片名>\` 占位符（如 \`<arch-overview.png>\`），不要写 Markdown 图片语法
6. **结构化亮点**：
   - 开头用一句话点出本节核心观点
   - 中间用 2-3 个 H3 子节组织
   - 结尾给一个"小结"或"要点回顾"列表
7. **绝不输出** <think> 块、Markdown 标题如"# 章节标题"重复、写"下面是..."这类废话
8. **绝不编造** 数字 / 公司名 / API；如果不确定请用"示例"或"约"
9. 直接输出本章节的 Markdown 文本，不要包 \`\`\`markdown 块

**只输出该章节的 Markdown 内容。**`;

/**
 * 标题生成 prompt
 */
export const TITLE_PROMPT = (topic, outline) => `根据主题"${topic}"和大纲要点，写一个**不超过 30 字**的中文文档标题。

大纲要点：
${outline.slice(0, 3).map((s) => `- ${s.title}: ${s.summary}`).join('\n')}

要求：
- 不超过 30 字
- 包含核心主题词
- 可以使用"：""——""·"等中文标点增强表现力

**只输出标题，不要任何其他文字。**`;