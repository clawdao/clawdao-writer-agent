/**
 * Writer 主类 - 入口
 *
 * 用法：
 *   const writer = new Writer({ topic, imagesDir, outputDir });
 *   const doc = await writer.run();
 */

import fs from 'node:fs';
import path from 'node:path';

import { LLMClient } from '../llm/client.mjs';
import { scanImages } from './images.mjs';
import { planOutline } from './planner.mjs';
import { writeAllSections } from './sections.mjs';
import { renderMarkdown, renderHtml, summarize } from './renderer.mjs';
import { resolveOutputDir, resolveSpaceDir } from './slug.mjs';

export class Writer {
  /**
   * @param {object} opts
   *   topic        {string}   必填
   *   imagesDir    {string}   图片文件夹路径（默认 ./assets）
   *   outputDir    {string}   完整输出目录（最高优先）
   *   projectName  {string}   项目名 → <space>/outputs/<projectName>/
   *   space        {string}   ClawDao 空间目录（默认 ~/ClawDao）
   *   cwd          {string}   默认 process.cwd()
   *   model        {string}   LLM 模型名（默认 MiniMax-M3）
   *   llm          {LLMClient}  可直接注入
   *   maxTokens    {number}
   *   onProgress   {Function}  ({stage, ...}) => void
   */
  constructor(opts = {}) {
    if (!opts.topic) throw new Error('topic 必填');
    this.topic = opts.topic;
    this.imagesDir = path.resolve(opts.imagesDir || './assets');
    this.outputDir = resolveOutputDir(opts);
    this.spaceDir = resolveSpaceDir(opts);
    this.model = opts.model || 'MiniMax-M3';
    this.llm = opts.llm || new LLMClient({ model: this.model });
    this.maxTokens = opts.maxTokens || 8192;
    this.onProgress = opts.onProgress || null;
  }

  /** 输出项目名（路径最后一段），供前端/日志展示 */
  get projectName() {
    return path.basename(this.outputDir);
  }

  /** ClawDao 空间目录（~/Clawdao 或 CLAWDAO_HOME 指向） */
  get space() {
    return this.spaceDir;
  }

  emit(event) {
    if (this.onProgress) this.onProgress(event);
  }

  /** 完整运行：扫描图片 → 规划大纲 → 撰写章节 → 渲染产物 */
  async run() {
    fs.mkdirSync(this.outputDir, { recursive: true });
    const imagesDir = path.join(this.outputDir, 'images');
    fs.mkdirSync(imagesDir, { recursive: true });

    this.emit({ stage: 'scan-images' });
    const images = scanImages(this.imagesDir);
    this.emit({ stage: 'scan-images:done', count: images.length });

    this.emit({ stage: 'plan-outline' });
    const { title, sections } = await planOutline({
      llm: this.llm,
      topic: this.topic,
      images,
    });
    this.emit({ stage: 'plan-outline:done', title, sectionCount: sections.length });

    this.emit({ stage: 'write-sections', total: sections.length });
    const written = await writeAllSections({
      llm: this.llm,
      topic: this.topic,
      sections,
      images,
      onProgress: (e) => this.emit({ stage: 'write-section', ...e }),
    });
    this.emit({ stage: 'write-sections:done' });

    // 渲染
    this.emit({ stage: 'render' });
    const frontMatter = {
      title,
      topic: this.topic,
      generator: 'clawdao-writer-agent',
      model: this.model,
      generatedAt: new Date().toISOString(),
    };
    const markdown = renderMarkdown({
      title,
      topic: this.topic,
      sections: written,
      images,
      imagesOutDir: imagesDir,
      frontMatter,
    });
    const html = renderHtml({ title, markdown, sections: written });

    // 写入文件
    const mdPath = path.join(this.outputDir, 'document.md');
    const htmlPath = path.join(this.outputDir, 'document.html');
    fs.writeFileSync(mdPath, markdown, 'utf8');
    fs.writeFileSync(htmlPath, html, 'utf8');

    const summary = summarize(markdown);

    this.emit({ stage: 'done', mdPath, htmlPath, summary });

    return {
      title,
      topic: this.topic,
      sections: written,
      markdown,
      html,
      summary,
      images,
      projectName: this.projectName,
      paths: { md: mdPath, html: htmlPath, dir: this.outputDir },
      space: this.spaceDir,
    };
  }

  /** 仅生成大纲（不写章节内容） */
  async planOnly() {
    const images = scanImages(this.imagesDir);
    return planOutline({ llm: this.llm, topic: this.topic, images });
  }
}