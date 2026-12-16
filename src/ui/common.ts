import {
  asValues,
  DateRange,
  dayNumber,
  displayName,
  fromDayNumber,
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

export function presetDateRange(filter: string, base = today()): DateRange | null {
  if (filter === "week") {
    const day = dayNumber(base);
    const monday = day - ((new Date(day * 86400000).getUTCDay() + 6) % 7);
    return { start: fromDayNumber(monday), end: fromDayNumber(monday + 6) };
  }
  if (filter === "month") {
    const [year, month] = base.split("-").map(Number);
    return {
      start: `${base.slice(0, 7)}-01`,
      end: new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10),
    };
  }
  const months = filter === "2months" ? 2 : filter === "3months" ? 3 : filter === "6months" ? 6 : 0;
  if (months > 0) return { start: shiftMonth(base, -(months - 1)), end: base };
  return null;
}

function shiftMonth(date: string, offset: number): string {
  const source = new Date(`${date}T00:00:00Z`);
  const target = new Date(Date.UTC(source.getUTCFullYear(), source.getUTCMonth() + offset, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(source.getUTCDate(), lastDay));
  return target.toISOString().slice(0, 10);
}

export function rawText(record: NoteRecord, key: string): string {
  const value = record.fields[key];
  if (value === null || value === undefined) return "";
  if (typeof value === "object" && !Array.isArray(value)) return JSON.stringify(value);
  return asValues(value).join("、");
}

export function recordSearchText(record: NoteRecord): string {
  const fieldText = Object.keys(record.fields)
    .map((key) => `${key} ${rawText(record, key)}`)
    .join("\n");
  return [record.name, displayName(record), record.path, fieldText]
    .join("\n")
    .toLocaleLowerCase();
}

const ENTITY_PERSON_FIELD = /^(?:负责人|建|艺|水|暖|电|设计|校对|审核|审定|校核|复核|[^-]+-(?:设|校|审|其))$/;
const NON_PERSON_VALUE = /^(?:【N】|N|[-—]+)$/i;

export function personNames(value: unknown): string[] {
  return [...new Set(
    asValues(value)
      .flatMap((item) => item.split(/[、，,;；]/))
      .map((item) => item.replace(/^\[\[|\]\]$/g, "").split("|")[0].trim())
      .filter((item) => item && !NON_PERSON_VALUE.test(item)),
  )];
}

export function entityPersonNames(record: NoteRecord): string[] {
  if (record.kind === "daily") return [];
  return [...new Set(
    Object.entries(record.fields)
      .filter(([field]) => ENTITY_PERSON_FIELD.test(field))
      .flatMap(([, value]) => personNames(value)),
  )];
}

export function dailyPersonNames(record: NoteRecord): string[] {
  return record.kind === "daily" ? personNames(record.fields["对接人"]) : [];
}

export function matchesPersonFilters(
  record: NoteRecord,
  entityPeople: string[],
  dailyPeople: string[],
): boolean {
  if (record.kind === "daily") {
    const names = dailyPersonNames(record);
    return dailyPeople.length === 0 || dailyPeople.some((name) => names.includes(name));
  }
  const names = entityPersonNames(record);
  return entityPeople.length === 0 || entityPeople.some((name) => names.includes(name));
}

export function projectNumber(record: NoteRecord): string {
  return rawText(record, "项目编号");
}

export function compareProjectNumbers(a: NoteRecord, b: NoteRecord): number {
  const aNumber = projectNumber(a);
  const bNumber = projectNumber(b);
  if (!aNumber && !bNumber) return displayName(a).localeCompare(displayName(b), "zh-CN", { numeric: true });
  if (!aNumber) return 1;
  if (!bNumber) return -1;
  return aNumber.localeCompare(bNumber, "zh-CN", { numeric: true, sensitivity: "base" }) ||
    displayName(a).localeCompare(displayName(b), "zh-CN", { numeric: true });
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

export function relatedProjects(record: NoteRecord, snapshot: Snapshot): NoteRecord[] {
  if (record.kind === "project") return [record];
  if (record.kind === "daily") {
    const paths = snapshot.dailyRelations.get(record.path)?.projectPaths ?? new Set<string>();
    return snapshot.projects.filter((project) => paths.has(project.path));
  }
  return snapshot.projects.filter((project) => snapshot.projectUnits.get(project.path)?.has(record.path));
}

export function lastActivity(record: NoteRecord, snapshot: Snapshot): string {
  if (record.kind === "daily") return record.date;
  return relatedDailies(record, snapshot)[0]?.date ?? "";
}

export function matchesStatusFilters(
  record: NoteRecord,
  entityStatuses: string[],
  dailyStatuses: string[],
): boolean {
  if (record.kind === "daily") {
    return dailyStatuses.length === 0 || dailyStatuses.includes(record.completion);
  }
  return entityStatuses.length === 0 || entityStatuses.includes(record.status);
}

export function matchesTypeFilters(record: NoteRecord, types: string[]): boolean {
  return record.kind !== "daily" || types.length === 0 || types.includes(record.noteType);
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
