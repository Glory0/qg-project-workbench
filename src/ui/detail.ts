import { App, Modal } from "obsidian";
import { NoteRecord } from "../model";
import {
  addStatus,
  formatRange,
  rawText,
  recordTitle,
  relatedDailies,
  relatedUnits,
  scheduleRange,
} from "./common";
import { UiContext } from "./types";

export class RecordDetailModal extends Modal {
  constructor(
    app: App,
    private readonly context: UiContext,
    private readonly record: NoteRecord,
  ) {
    super(app);
  }

  onOpen(): void {
    const { contentEl, record, context } = this;
    contentEl.empty();
    contentEl.addClass("qg-detail-modal");
    const heading = contentEl.createDiv({ cls: "qg-detail-heading" });
    const title = heading.createDiv();
    title.createEl("h2", { text: recordTitle(record) });
    title.createDiv({ cls: "qg-muted", text: record.path });
    addStatus(heading, record);

    const open = contentEl.createEl("button", { text: "打开原笔记", cls: "mod-cta" });
    open.addEventListener("click", () => {
      this.close();
      context.openPath(record.path);
    });

    const summary = contentEl.createDiv({ cls: "qg-detail-summary" });
    addSummary(summary, "对象", record.kind === "project" ? "项目" : record.kind === "unit" ? "单体" : "每日工作");
    addSummary(summary, "日期", record.date || "未填写");
    addSummary(summary, "开始—结束", formatRange(scheduleRange(record)));
    addSummary(summary, "工作记录", String(relatedDailies(record, context.snapshot).length));

    this.renderRelations();
    contentEl.createEl("h3", { text: "全部 Frontmatter" });
    const fields = contentEl.createDiv({ cls: "qg-detail-fields" });
    const entries = Object.entries(record.fields);
    if (entries.length === 0) fields.createDiv({ cls: "qg-panel-empty", text: "此笔记没有 Frontmatter。" });
    for (const [key, value] of entries) {
      const row = fields.createDiv({ cls: "qg-detail-field" });
      row.createDiv({ cls: "qg-detail-field-name", text: key });
      const text = value === null || value === undefined
        ? ""
        : typeof value === "object" && !Array.isArray(value)
          ? JSON.stringify(value)
          : rawText(record, key);
      row.createDiv({ cls: "qg-detail-field-value", text: text || "—" });
    }
    contentEl.createDiv({
      cls: "qg-detail-footnote",
      text: "只读详情：本插件不会修改笔记，也不读取每日工作正文。",
    });
  }

  private renderRelations(): void {
    const { contentEl, record, context } = this;
    const projects = relatedProjects(record, context);
    const units = relatedUnits(record, context.snapshot);
    const dailies = relatedDailies(record, context.snapshot);
    this.renderRelationSection("关联项目", projects.filter((item) => item.path !== record.path));
    this.renderRelationSection("关联单体", units.filter((item) => item.path !== record.path));
    this.renderRelationSection("关联每日工作", dailies.filter((item) => item.path !== record.path).slice(0, 100));
    if (dailies.length > 100) {
      contentEl.createDiv({ cls: "qg-muted", text: `关联日记较多，仅列出前 100 篇，共 ${dailies.length} 篇。` });
    }
  }

  private renderRelationSection(title: string, records: NoteRecord[]): void {
    const section = this.contentEl.createEl("section", { cls: "qg-detail-relations" });
    section.createEl("h3", { text: `${title}（${records.length}）` });
    if (records.length === 0) {
      section.createDiv({ cls: "qg-panel-empty", text: "暂无关联记录" });
      return;
    }
    const list = section.createDiv({ cls: "qg-detail-link-list" });
    for (const record of records) {
      const button = list.createEl("button", { cls: "qg-detail-link" });
      button.createSpan({ text: record.kind === "daily" && record.date ? `${record.date} · ` : "" });
      button.createSpan({ text: recordTitle(record) });
      button.addEventListener("click", () => {
        this.close();
        this.context.openRecord(record);
      });
    }
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

function relatedProjects(record: NoteRecord, context: UiContext): NoteRecord[] {
  if (record.kind === "project") return [record];
  const paths = record.kind === "daily"
    ? context.snapshot.dailyRelations.get(record.path)?.projectPaths
    : new Set(
        context.snapshot.projects
          .filter((project) => context.snapshot.projectUnits.get(project.path)?.has(record.path))
          .map((project) => project.path),
      );
  return [...(paths ?? [])]
    .map((path) => context.snapshot.records.get(path))
    .filter((item): item is NoteRecord => Boolean(item));
}

function addSummary(parent: HTMLElement, label: string, value: string): void {
  const item = parent.createDiv();
  item.createDiv({ cls: "qg-metric-label", text: label });
  item.createEl("strong", { text: value });
}
