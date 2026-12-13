import { NoteRecord } from "../model";
import {
  emptyState,
  formatRange,
  lastActivity,
  rawText,
  recordTitle,
  relatedDailies,
  relatedUnits,
  scheduleRange,
} from "./common";
import { EntityMode, UiContext } from "./types";

interface Column {
  id: string;
  label: string;
  value: (record: NoteRecord, context: UiContext) => string;
}

export const DEFAULT_TABLE_COLUMNS: Record<EntityMode, string[]> = {
  project: ["name", "stage", "status", "owner", "start", "end", "unitCount", "dailyCount", "lastActivity"],
  unit: [
    "name",
    "projects",
    "stage",
    "status",
    "owner",
    "start",
    "end",
    "planDates",
    "dailyCount",
    "lastActivity",
  ],
  daily: ["date", "name", "projects", "units", "type", "completion", "person", "deadline", "dc"],
};

const MODE_LABELS: Record<EntityMode, string> = { project: "项目", unit: "单体", daily: "每日工作" };

export function renderTable(context: UiContext): void {
  const { state, container } = context;
  const toolbar = container.createDiv({ cls: "qg-view-toolbar qg-table-toolbar" });
  const mode = toolbar.createEl("select", { cls: "qg-compact-select" });
  for (const kind of ["project", "unit", "daily"] as EntityMode[]) {
    mode.createEl("option", { text: MODE_LABELS[kind], value: kind });
  }
  mode.value = state.tableMode;
  mode.addEventListener("change", () => {
    state.tableMode = mode.value as EntityMode;
    state.tablePage = 0;
    state.tableSortKey = state.tableMode === "daily" ? "date" : "name";
    state.tableSortDirection = state.tableMode === "daily" ? "desc" : "asc";
    context.rerender();
  });
  toolbar.createSpan({ text: "点击表头排序 · 点击行查看完整属性与关联", cls: "qg-toolbar-note" });

  const records = getRecords(context);
  const columns = availableColumns(context);
  ensureColumns(state.tableColumns[state.tableMode], columns);
  renderColumnPicker(toolbar, context, columns);
  if (records.length === 0) {
    emptyState(context, `没有符合筛选条件的${MODE_LABELS[state.tableMode]}记录。`);
    return;
  }

  const selected = state.tableColumns[state.tableMode]
    .map((id) => columns.find((column) => column.id === id))
    .filter((column): column is Column => Boolean(column));
  const sortColumn = columns.find((column) => column.id === state.tableSortKey) ?? selected[0];
  const sorted = [...records];
  if (sortColumn) {
    const direction = state.tableSortDirection === "asc" ? 1 : -1;
    sorted.sort((a, b) =>
      direction * sortColumn.value(a, context).localeCompare(sortColumn.value(b, context), "zh-CN", {
        numeric: true,
        sensitivity: "base",
      }),
    );
  }
  const pageSize = Math.max(10, Math.min(50, context.settings.maxRows));
  const pageCount = Math.max(1, Math.ceil(sorted.length / pageSize));
  state.tablePage = Math.min(Math.max(0, state.tablePage), pageCount - 1);
  const visible = sorted.slice(state.tablePage * pageSize, (state.tablePage + 1) * pageSize);

  const wrapper = container.createDiv({ cls: "qg-table-wrapper" });
  const table = wrapper.createEl("table", { cls: "qg-table" });
  const header = table.createEl("thead").createEl("tr");
  for (const column of selected) {
    const th = header.createEl("th");
    const button = th.createEl("button", { cls: "qg-table-sort" });
    button.createSpan({ text: column.label });
    if (sortColumn?.id === column.id) {
      button.createSpan({ text: state.tableSortDirection === "asc" ? " ▲" : " ▼" });
    }
    button.addEventListener("click", () => {
      if (state.tableSortKey === column.id) {
        state.tableSortDirection = state.tableSortDirection === "asc" ? "desc" : "asc";
      } else {
        state.tableSortKey = column.id;
        state.tableSortDirection = "asc";
      }
      state.tablePage = 0;
      context.rerender();
    });
  }
  const body = table.createEl("tbody");
  for (const record of visible) {
    const row = body.createEl("tr", { attr: { tabindex: "0" } });
    for (const column of selected) {
      const text = column.value(record, context) || "—";
      const cell = row.createEl("td", { text });
      cell.title = text;
      if (column.id === "name") cell.addClass("qg-table-name");
    }
    row.addEventListener("click", () => context.openRecord(record));
    row.addEventListener("keydown", (event) => {
      if (event.key === "Enter") context.openRecord(record);
    });
  }

  const pagination = container.createDiv({ cls: "qg-pagination" });
  const previous = pagination.createEl("button", { text: "上一页", cls: "qg-secondary-button" });
  previous.disabled = state.tablePage <= 0;
  previous.addEventListener("click", () => {
    state.tablePage -= 1;
    context.rerender();
  });
  pagination.createSpan({
    text: `第 ${state.tablePage + 1} / ${pageCount} 页 · 共 ${sorted.length} 条`,
    cls: "qg-page-info",
  });
  const next = pagination.createEl("button", { text: "下一页", cls: "qg-secondary-button" });
  next.disabled = state.tablePage >= pageCount - 1;
  next.addEventListener("click", () => {
    state.tablePage += 1;
    context.rerender();
  });
}

function getRecords(context: UiContext): NoteRecord[] {
  if (context.state.tableMode === "project") return context.projects;
  if (context.state.tableMode === "unit") return context.units;
  return context.dailies;
}

function availableColumns(context: UiContext): Column[] {
  const mode = context.state.tableMode;
  const raw = (id: string, label: string, field = id): Column => ({
    id,
    label,
    value: (record) => rawText(record, field),
  });
  const count = (id: string, label: string): Column => ({
    id,
    label,
    value: (record, context) => String(relatedDailies(record, context.snapshot).length),
  });
  const common: Column[] = [
    { id: "name", label: "名称", value: recordTitle },
    { id: "projects", label: "项目", value: (record) => record.projects.join("、") },
    { id: "stage", label: "阶段", value: (record) => record.stage },
    { id: "status", label: "进行状态", value: (record) => record.status },
    raw("owner", "负责人", "负责人"),
    raw("start", "开始时间", "开始时间"),
    raw("end", "结束时间", "结束时间"),
    {
      id: "range",
      label: "开始—结束",
      value: (record) => formatRange(scheduleRange(record)),
    },
    {
      id: "planDates",
      label: "计划 / 节点",
      value: (record) => record.planDates
        .filter((item) => /^(计划|节点)[123]$/.test(item.field))
        .map((item) => `${item.field}:${item.date}`)
        .join("；"),
    },
    count("dailyCount", "日记数"),
    {
      id: "lastActivity",
      label: "最近活动",
      value: (record, context) => lastActivity(record, context.snapshot),
    },
    { id: "date", label: "日期", value: (record) => record.date },
    { id: "units", label: "单体", value: (record) => record.units.join("、") },
    { id: "type", label: "类型", value: (record) => record.noteType },
    { id: "completion", label: "是否完成", value: (record) => record.completion },
    raw("person", "对接人", "对接人"),
    { id: "deadline", label: "DL", value: (record) => record.deadline },
    { id: "dc", label: "DC", value: (record) => record.dc },
    {
      id: "unitCount",
      label: "单体数",
      value: (record, context) => String(relatedUnits(record, context.snapshot).length),
    },
  ];
  const allowed = mode === "project"
    ? common.filter((column) => !["units", "type", "completion", "person", "deadline", "dc", "date"].includes(column.id))
    : mode === "unit"
      ? common.filter((column) => !["unitCount", "type", "completion", "person", "deadline", "dc", "date", "units"].includes(column.id))
      : common.filter((column) => ["date", "name", "projects", "units", "type", "completion", "person", "deadline", "dc", "stage"].includes(column.id));
  const dynamic = dynamicFieldColumns(context, mode);
  const ids = new Set(allowed.map((column) => column.id));
  return [...allowed, ...dynamic.filter((column) => !ids.has(column.id))];
}

function dynamicFieldColumns(context: UiContext, mode: EntityMode): Column[] {
  const records = mode === "project"
    ? context.snapshot.projects
    : mode === "unit"
      ? context.snapshot.units
      : context.snapshot.dailies;
  const discovered = records.flatMap((record) => Object.keys(record.fields));
  const known = new Set(TABLE_FIELDS[mode]);
  const fields = [
    ...TABLE_FIELDS[mode],
    ...[...new Set(discovered.filter((field) => !known.has(field)))].sort((a, b) => a.localeCompare(b, "zh-CN")),
  ];
  return [...new Set(fields)].map((field) => ({
    id: `field:${field}`,
    label: field,
    value: (record: NoteRecord) => rawText(record, field),
  }));
}

const TABLE_FIELDS: Record<EntityMode, string[]> = {
  project: ["笔记属性", "项目名称", "阶段", "进行状态", "负责人", "开始时间", "结束时间", "计划1", "计划1事件", "计划2", "计划2事件", "计划3", "计划3事件", "节点1", "节点1事件", "节点2", "节点2事件", "节点3", "节点3事件"],
  unit: ["笔记属性", "项目名称", "单体", "阶段", "进行状态", "负责人", "开始时间", "结束时间", "计划1", "计划1事件", "计划2", "计划2事件", "计划3", "计划3事件", "节点1", "节点1事件", "节点2", "节点2事件", "节点3", "节点3事件"],
  daily: ["笔记属性", "日期", "项目名称", "单体", "阶段", "类型", "是否完成", "对接人", "DL", "DC"],
};

function ensureColumns(selected: string[], available: Column[]): void {
  for (let index = selected.length - 1; index >= 0; index -= 1) {
    if (!available.some((column) => column.id === selected[index])) selected.splice(index, 1);
  }
  if (selected.length === 0 && available[0]) selected.push(available[0].id);
}

function renderColumnPicker(toolbar: HTMLElement, context: UiContext, columns: Column[]): void {
  const details = toolbar.createEl("details", { cls: "qg-column-picker" });
  const selected = context.state.tableColumns[context.state.tableMode];
  details.createEl("summary", { text: `显示列（${selected.length}）` });
  const menu = details.createDiv({ cls: "qg-column-menu" });
  for (const column of columns) {
    const label = menu.createEl("label");
    const input = label.createEl("input", { attr: { type: "checkbox" } });
    input.checked = selected.includes(column.id);
    label.createSpan({ text: column.label });
    input.addEventListener("change", () => {
      if (input.checked && !selected.includes(column.id)) selected.push(column.id);
      if (!input.checked && selected.length > 1) {
        const index = selected.indexOf(column.id);
        if (index >= 0) selected.splice(index, 1);
      } else if (!input.checked) {
        input.checked = true;
        return;
      }
      context.rerender();
    });
  }
}
