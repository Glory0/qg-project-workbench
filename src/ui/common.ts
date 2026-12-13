import {
  asValues,
  DateRange,
  dayNumber,
  displayName,
  NoteRecord,
  parseDate,
  rangeOf,
  Snapshot,
} from "../model";
import { UiContext } from "./types";

export function today(): string {
  const date = new Date();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

export function rawText(record: NoteRecord, key: string): string {
  const value = record.fields[key];
  if (value === null || value === undefined) return "";
  if (typeof value === "object" && !Array.isArray(value)) return JSON.stringify(value);
  return asValues(value).join("、");
}

export function scheduleRange(record: NoteRecord): DateRange | null {
  const start = parseDate(record.fields["开始时间"]);
  const end = parseDate(record.fields["结束时间"]);
  if (!start && !end) return null;
  return { start: start || end, end: end || start };
}

export function relatedDailies(record: NoteRecord, snapshot: Snapshot): NoteRecord[] {
  if (record.kind === "daily") return [record];
  const paths = record.kind === "project"
    ? snapshot.projectDailies.get(record.path)
    : snapshot.unitDailies.get(record.path);
  return [...(paths ?? [])]
    .map((path) => snapshot.records.get(path))
    .filter((item): item is NoteRecord => Boolean(item))
    .sort((a, b) => b.date.localeCompare(a.date));
}

export function relatedUnits(record: NoteRecord, snapshot: Snapshot): NoteRecord[] {
  if (record.kind === "unit") return [record];
  if (record.kind === "daily") {
    return [...(snapshot.dailyRelations.get(record.path)?.unitPaths ?? [])]
      .map((path) => snapshot.records.get(path))
      .filter((item): item is NoteRecord => Boolean(item));
  }
  return [...(snapshot.projectUnits.get(record.path) ?? [])]
    .map((path) => snapshot.records.get(path))
    .filter((item): item is NoteRecord => Boolean(item));
}

export function lastActivity(record: NoteRecord, snapshot: Snapshot): string {
  if (record.kind === "daily") return record.date;
  return relatedDailies(record, snapshot)[0]?.date ?? "";
}

export function isComplete(record: NoteRecord): boolean {
  const value = (record.kind === "daily" ? record.completion : record.status).toLocaleLowerCase();
  if (/未完成|十万火急|跟踪中|inbox|🚩|🔥/.test(value)) return false;
  return /已完成|^完成|yes|done|cancel|取消|✅/.test(value);
}

export function addStatus(parent: HTMLElement, record: NoteRecord): void {
  const value = record.kind === "daily" ? record.completion : record.status;
  if (!value) return;
  const tone = isComplete(record) ? "done" : /暂停|停止|hold/.test(value) ? "paused" : "active";
  parent.createSpan({ text: value, cls: `qg-status qg-status-${tone}` });
}

export function addBadge(parent: HTMLElement, text: string, cls = ""): void {
  if (text) parent.createSpan({ text, cls: `qg-badge ${cls}` });
}

export function formatRange(range: DateRange | null): string {
  if (!range) return "未设置";
  return range.start === range.end ? range.start : `${range.start} → ${range.end}`;
}

export function actualRange(record: NoteRecord, snapshot: Snapshot): DateRange | null {
  return rangeOf(relatedDailies(record, snapshot).map((daily) => daily.date));
}

export function upcomingDates(record: NoteRecord): { date: string; label: string; event: string }[] {
  const result: { date: string; label: string; event: string }[] = [];
  if (record.kind === "daily") {
    const date = parseDate(record.deadline);
    if (date) result.push({ date, label: "DL", event: record.name });
  } else {
    for (const item of record.planDates) {
      if (!/^(计划|节点)[123]$/.test(item.field)) continue;
      result.push({
        date: item.date,
        label: item.field,
        event: rawText(record, `${item.field}事件`),
      });
    }
  }
  return result.sort((a, b) => a.date.localeCompare(b.date));
}

export function isOverdue(record: NoteRecord): boolean {
  if (isComplete(record)) return false;
  const now = dayNumber(today());
  return upcomingDates(record).some((item) => dayNumber(item.date) < now);
}

export function daysSince(date: string): number {
  return date ? dayNumber(today()) - dayNumber(date) : Number.POSITIVE_INFINITY;
}

export function emptyState(context: UiContext, text: string): void {
  context.container.createDiv({ cls: "qg-empty", text });
}

export function limitNote(context: UiContext, total: number, visible: number): void {
  if (total <= visible) return;
  context.container.createDiv({
    cls: "qg-limit-note",
    text: `为保持流畅，仅显示前 ${visible} 条，共 ${total} 条。请使用顶部筛选。`,
  });
}

export function recordTitle(record: NoteRecord): string {
  return displayName(record);
}

export function openSourceButton(parent: HTMLElement, context: UiContext, record: NoteRecord): void {
  const button = parent.createEl("button", { text: "打开原笔记", cls: "qg-secondary-button" });
  button.addEventListener("click", (event) => {
    event.stopPropagation();
    context.openPath(record.path);
  });
}
