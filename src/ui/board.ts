import { NoteRecord } from "../model";
import {
  addBadge,
  addStatus,
  emptyState,
  formatRange,
  isOverdue,
  lastActivity,
  limitNote,
  rawText,
  recordTitle,
  relatedDailies,
  scheduleRange,
  upcomingDates,
} from "./common";
import { BoardMode, UiContext } from "./types";

const GROUPS: Record<BoardMode, { id: string; label: string }[]> = {
  unit: [
    { id: "status", label: "进行状态" },
    { id: "stage", label: "阶段" },
    { id: "project", label: "项目" },
    { id: "owner", label: "负责人" },
    { id: "plan", label: "计划日期" },
  ],
  daily: [
    { id: "completion", label: "是否完成" },
    { id: "type", label: "类型" },
    { id: "person", label: "对接人" },
    { id: "project", label: "项目" },
    { id: "unit", label: "单体" },
    { id: "date", label: "日期（月）" },
  ],
};

export function renderBoard(context: UiContext): void {
  const { container, state } = context;
  const toolbar = container.createDiv({ cls: "qg-view-toolbar" });
  const mode = toolbar.createEl("select", { cls: "qg-compact-select" });
  mode.createEl("option", { text: "单体卡片", value: "unit" });
  mode.createEl("option", { text: "每日工作卡片", value: "daily" });
  mode.value = state.boardMode;
  mode.addEventListener("change", () => {
    state.boardMode = mode.value as BoardMode;
    state.boardGroup = GROUPS[state.boardMode][0].id;
    state.collapsedBoard.clear();
    context.rerender();
  });

  const group = toolbar.createEl("select", { cls: "qg-compact-select" });
  for (const option of GROUPS[state.boardMode]) {
    group.createEl("option", { text: `按${option.label}分组`, value: option.id });
  }
  if (!GROUPS[state.boardMode].some((item) => item.id === state.boardGroup)) {
    state.boardGroup = GROUPS[state.boardMode][0].id;
  }
  group.value = state.boardGroup;
  group.addEventListener("change", () => {
    state.boardGroup = group.value;
    state.collapsedBoard.clear();
    context.rerender();
  });
  toolbar.createSpan({ text: "只读看板 · 点击卡片查看详情；拖动写回尚未启用", cls: "qg-toolbar-note" });

  const records = state.boardMode === "unit" ? context.units : context.dailies;
  if (records.length === 0) {
    emptyState(context, state.boardMode === "unit" ? "没有符合筛选条件的单体。" : "没有符合筛选条件的每日工作记录。");
    return;
  }
  const visible = records.slice(0, context.settings.maxRows);
  const selectedUnitNames = state.unitPaths
    .map((path) => context.snapshot.records.get(path))
    .filter((record): record is NoteRecord => record?.kind === "unit")
    .map(recordTitle);
  const selectedProjectNames = state.projectPaths
    .map((path) => context.snapshot.records.get(path))
    .filter((record): record is NoteRecord => record?.kind === "project")
    .map(recordTitle);
  const groups = new Map<string, NoteRecord[]>();
  for (const record of visible) {
    const keys = boardGroupValues(record, state.boardMode, state.boardGroup, selectedUnitNames, selectedProjectNames);
    for (const key of keys) {
      const current = groups.get(key) ?? [];
      current.push(record);
      groups.set(key, current);
    }
  }

  const board = container.createDiv({ cls: "qg-board" });
  for (const [name, items] of [...groups].sort((a, b) => a[0].localeCompare(b[0], "zh-CN"))) {
    const collapseKey = `${state.boardMode}:${state.boardGroup}:${name}`;
    const collapsed = state.collapsedBoard.has(collapseKey);
    const column = board.createDiv({ cls: `qg-board-column ${collapsed ? "qg-board-collapsed" : ""}` });
    const heading = column.createEl("button", { cls: "qg-board-heading" });
    heading.createSpan({ text: collapsed ? "▸" : "▾", cls: "qg-collapse-icon" });
    heading.createSpan({ text: name, cls: "qg-board-column-title" });
    heading.createSpan({ text: String(items.length), cls: "qg-count-badge" });
    heading.addEventListener("click", () => {
      if (collapsed) state.collapsedBoard.delete(collapseKey);
      else state.collapsedBoard.add(collapseKey);
      context.rerender();
    });
    if (collapsed) continue;
    const cards = column.createDiv({ cls: "qg-board-cards" });
    for (const record of items) renderCard(cards, context, record);
  }
  limitNote(context, records.length, visible.length);
}

export function boardGroupValues(
  record: NoteRecord,
  mode: BoardMode,
  group: string,
  selectedUnitNames: string[] = [],
  selectedProjectNames: string[] = [],
): string[] {
  if (mode === "daily" && group === "person") {
    const people = rawText(record, "对接人").split("、").map((name) => name.trim()).filter(Boolean);
    return people.length > 0 ? people : ["未填写对接人"];
  }
  if (group === "project") {
    const projects = selectedProjectNames.length > 0
      ? selectedProjectNames.filter((name) => record.projects.includes(name))
      : record.projects;
    return projects.length > 0 ? [...new Set(projects)] : ["未关联项目"];
  }
  if (mode === "daily" && group === "unit") {
    const units = selectedUnitNames.length > 0
      ? selectedUnitNames.filter((name) => record.units.includes(name))
      : record.units;
    return units.length > 0 ? [...new Set(units)] : ["未关联单体"];
  }
  return [groupValue(record, mode, group)];
}

function groupValue(record: NoteRecord, mode: BoardMode, group: string): string {
  if (mode === "unit") {
    if (group === "stage") return record.stage || "未填写阶段";
    if (group === "owner") return rawText(record, "负责人").split("、")[0] || "未填写负责人";
    if (group === "plan") return upcomingDates(record)[0]?.date || "未设置计划 / 节点";
    return record.status || "未填写状态";
  }
  if (group === "type") return record.noteType || "未填写类型";
  if (group === "person") return rawText(record, "对接人").split("、")[0] || "未填写对接人";
  if (group === "date") return record.date ? record.date.slice(0, 7) : "未填写日期";
  return record.completion || "未填写完成状态";
}

function renderCard(parent: HTMLElement, context: UiContext, record: NoteRecord): void {
  const card = parent.createDiv({ cls: "qg-board-card", attr: { tabindex: "0" } });
  card.addEventListener("click", () => context.openRecord(record));
  card.addEventListener("keydown", (event) => {
    if (event.key === "Enter") context.openRecord(record);
  });
  const top = card.createDiv({ cls: "qg-board-card-top" });
  if (record.kind === "daily") top.createSpan({ text: record.date || "无日期", cls: "qg-card-date" });
  else addStatus(top, record);
  if (isOverdue(record)) addBadge(top, "逾期", "qg-badge-warning");
  card.createDiv({ cls: "qg-board-card-title", text: recordTitle(record) });
  const badges = card.createDiv({ cls: "qg-badges" });
  if (record.kind === "daily") {
    addBadge(badges, record.noteType);
    addBadge(badges, record.completion, /完成|YES|Done/i.test(record.completion) ? "qg-badge-done" : "");
    addBadge(badges, rawText(record, "对接人"));
  } else {
    addBadge(badges, record.stage);
    addBadge(badges, rawText(record, "负责人"));
  }
  if (record.kind === "daily") {
    card.createDiv({ cls: "qg-board-card-relation", text: record.projects.join("、") || "未关联项目" });
    card.createDiv({ cls: "qg-board-card-relation", text: record.units.join("、") || "未关联单体" });
    const dates = [
      record.deadline ? `DL ${record.deadline}` : "",
      record.dc ? `DC ${record.dc}` : "",
    ].filter(Boolean);
    if (dates.length) card.createDiv({ cls: "qg-card-date", text: dates.join(" · ") });
  } else {
    card.createDiv({ cls: "qg-board-card-relation", text: record.projects.join("、") || "未关联项目" });
    card.createDiv({ cls: "qg-card-date", text: `开始—结束：${formatRange(scheduleRange(record))}` });
    const upcoming = upcomingDates(record)[0];
    if (upcoming) card.createDiv({ cls: "qg-card-date", text: `${upcoming.label}：${upcoming.date}` });
    const activity = lastActivity(record, context.snapshot);
    card.createDiv({
      cls: "qg-board-card-footer",
      text: `${relatedDailies(record, context.snapshot).length} 篇记录${activity ? ` · 最近 ${activity}` : ""}`,
    });
  }
}
