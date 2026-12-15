import { App, TFile } from "obsidian";
import {
  asValues,
  buildSnapshot,
  emptySnapshot,
  extractHeadingValue,
  firstValue,
  NoteKind,
  NoteRecord,
  parseDate,
  planDatesFrom,
  Snapshot,
} from "./model";
import { isIncludedPath, QgSettings, splitSetting } from "./settings";

type IndexListener = (snapshot: Snapshot) => void;

export class QgIndex {
  private records = new Map<string, NoteRecord>();
  private snapshot = emptySnapshot();
  private listeners = new Set<IndexListener>();
  private pending = new Set<string>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private generation = 0;
  private flushing = false;
  building = false;

  constructor(
    private readonly app: App,
    private readonly getSettings: () => QgSettings,
  ) {}

  getSnapshot(): Snapshot {
    return this.snapshot;
  }

  onChange(listener: IndexListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(): void {
    for (const listener of this.listeners) listener(this.snapshot);
  }

  async build(): Promise<void> {
    const generation = ++this.generation;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.pending.clear();
    const nextRecords = new Map<string, NoteRecord>();
    this.building = true;
    this.emit();

    const settings = this.getSettings();
    const files = this.app.vault
      .getMarkdownFiles()
      .filter((file) => isIncludedPath(file.path, settings));

    for (let index = 0; index < files.length; index += 1) {
      try {
        await this.indexFile(files[index], settings, nextRecords);
      } catch (error) {
        console.warn(`QG 项目工作台：无法索引 ${files[index].path}`, error);
      }
      if (generation !== this.generation) return;
      if (index % 30 === 29) await yieldControl();
    }

    if (generation !== this.generation) return;
    this.records = nextRecords;
    this.rebuildSnapshot();
    this.building = false;
    this.emit();
    if (this.pending.size > 0) this.scheduleFlush();
  }

  queue(file: TFile): void {
    if (!isIncludedPath(file.path, this.getSettings())) {
      this.remove(file.path);
      return;
    }
    this.pending.add(file.path);
    this.scheduleFlush();
  }

  remove(path: string): void {
    this.pending.add(path);
    this.scheduleFlush();
  }

  private scheduleFlush(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.flush();
    }, 250);
  }

  private async flush(): Promise<void> {
    if (this.building || this.flushing) return;
    this.flushing = true;
    const paths = [...this.pending];
    this.pending.clear();
    const settings = this.getSettings();

    try {
      for (let index = 0; index < paths.length; index += 1) {
        const path = paths[index];
        try {
          const file = this.app.vault.getAbstractFileByPath(path);
          if (file instanceof TFile && file.extension === "md" && isIncludedPath(path, settings)) {
            await this.indexFile(file, settings);
          } else {
            this.records.delete(path);
          }
        } catch (error) {
          console.warn(`QG 项目工作台：无法更新索引 ${path}`, error);
        }
        if (index % 20 === 19) await yieldControl();
      }
      this.rebuildSnapshot();
      if (!this.building) this.emit();
    } finally {
      this.flushing = false;
      if (this.pending.size > 0) this.scheduleFlush();
    }
  }

  private async indexFile(
    file: TFile,
    settings: QgSettings,
    target: Map<string, NoteRecord> = this.records,
  ): Promise<void> {
    const cache = this.app.metadataCache.getFileCache(file);
    const frontmatter = (cache?.frontmatter ?? {}) as Record<string, unknown>;
    const noteAttributes = asValues(frontmatter["笔记属性"]);
    const kind = noteKind(noteAttributes);
    if (!kind) {
      target.delete(file.path);
      return;
    }

    const projects = asValues(frontmatter["项目名称"]);
    if (kind === "project" && projects.length === 0) projects.push(file.basename);
    const units = asValues(frontmatter["单体"]);
    let status = firstValue(frontmatter[settings.statusProperty]);

    if (kind !== "daily" && settings.statusSource === "heading") {
      const content = await this.app.vault.cachedRead(file);
      const extracted = extractHeadingValue(content, settings.statusHeading, settings.statusPrefix);
      if (extracted) status = extracted;
    }

    const record: NoteRecord = {
      path: file.path,
      name: file.basename,
      kind,
      fields: { ...frontmatter },
      projects,
      units,
      stage: firstValue(frontmatter["阶段"]),
      status,
      noteType: firstValue(frontmatter["类型"]),
      completion: firstValue(frontmatter["是否完成"]),
      date: parseDate(frontmatter["日期"]) || parseDate(file.basename),
      deadline: firstValue(frontmatter["DL"]),
      dc: firstValue(frontmatter["DC"]),
      planDates:
        kind === "daily"
          ? []
          : planDatesFrom(frontmatter, splitSetting(settings.planDateFields)),
    };
    target.set(file.path, record);
  }

  private rebuildSnapshot(): void {
    this.snapshot = buildSnapshot(this.records.values());
  }

  destroy(): void {
    this.generation += 1;
    if (this.timer) clearTimeout(this.timer);
    this.listeners.clear();
    this.pending.clear();
  }
}

function noteKind(attributes: string[]): NoteKind | null {
  if (attributes.includes("项目大纲")) return "project";
  if (attributes.includes("项目单体")) return "unit";
  if (attributes.includes("每日工作")) return "daily";
  return null;
}

function yieldControl(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}
