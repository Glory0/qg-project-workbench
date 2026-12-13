import {
  DateRange,
  dayNumber,
  fromDayNumber,
  NoteRecord,
  parseDate,
  rangeOf,
} from "../model";
import {
  emptyState,
  formatRange,
  rawText,
  recordTitle,
  relatedDailies,
  scheduleRange,
  today,
} from "./common";
import { GanttZoom, UiContext } from "./types";

interface GanttRow {
  record: NoteRecord;
  project?: NoteRecord;
  actual: NoteRecord[];
}

const ZOOM_LABELS: { value: GanttZoom; label: string }[] = [
  { value: "day", label: "日" },
  { value: "week", label: "周" },
  { value: "month", label: "月" },
  { value: "quarter", label: "季度" },
  { value: "year", label: "年" },
  { value: "fit", label: "适应宽度" },
];

export function renderGantt(context: UiContext): void {
  const { container, state } = context;
  const mobile = container.clientWidth > 0 && container.clientWidth < 650;
  const dailyPaths = new Set(context.dailies.map((item) => item.path));
  const visibleUnits = context.units.slice(0, context.settings.maxRows);
  const assigned = new Set<string>();
  const renderedUnits = new Set<string>();
  const rows: GanttRow[] = [];

  for (const project of context.projects) {
    for (const path of context.snapshot.projectUnits.get(project.path) ?? []) assigned.add(path);
  }
  for (const project of context.projects) {
    rows.push({ record: project, actual: filteredDailies(project, context, dailyPaths) });
    if (state.collapsedProjects.has(project.path)) continue;
    const unitPaths = context.snapshot.projectUnits.get(project.path) ?? new Set<string>();
    for (const unit of visibleUnits) {
      if (!unitPaths.has(unit.path) || renderedUnits.has(unit.path)) continue;
      renderedUnits.add(unit.path);
      rows.push({ record: unit, project, actual: filteredDailies(unit, context, dailyPaths) });
    }
  }
  const unassigned = visibleUnits.filter((unit) => !assigned.has(unit.path));
  for (const unit of unassigned) {
    if (renderedUnits.has(unit.path)) continue;
    renderedUnits.add(unit.path);
    rows.push({ record: unit, actual: filteredDailies(unit, context, dailyPaths) });
  }
  if (rows.length === 0) {
    emptyState(context, "没有符合筛选条件的项目或单体，或所有项目均已折叠。");
    return;
  }

  const allDates = rows.flatMap((row) => {
    const schedule = scheduleRange(row.record);
    return [
      ...(schedule ? [schedule.start, schedule.end] : []),
      ...row.record.planDates.map((item) => item.date),
      ...row.actual.map((daily) => daily.date),
    ];
  });
  const bounds = rangeOf([...allDates, today()]);
  if (!bounds) {
    emptyState(context, "当前筛选结果没有可显示的日期。");
    return;
  }

  const unitActivityCount = visibleUnits.reduce(
    (total, unit) => total + filteredDailies(unit, context, dailyPaths).length,
    0,
  );
  const autoCollapseActivities = unitActivityCount > context.settings.maxRows;
  renderToolbar(context, rows, unassigned.length, autoCollapseActivities);
  const labelWidth = mobile ? 170 : 270;
  const scale = getScale(state.ganttZoom, Math.max(420, container.clientWidth - labelWidth - 5));
  const start = dayNumber(bounds.start) - scale.padding;
  const end = dayNumber(bounds.end) + scale.padding;
  const days = Math.max(1, end - start + 1);
  const dayWidth = state.ganttZoom === "fit" ? Math.max(0.25, scale.width / days) : scale.dayWidth;
  const timelineWidth = Math.max(mobile ? 420 : 520, Math.ceil(days * dayWidth));
  const pixelsPerDay = timelineWidth / days;
  const columns = `${labelWidth}px ${timelineWidth}px`;

  const legend = container.createDiv({ cls: "qg-gantt-legend" });
  legend.createSpan({ text: "━ 开始—结束", cls: "qg-plan-legend" });
  legend.createSpan({ text: "● 计划 1～3", cls: "qg-plan-dot-legend" });
  legend.createSpan({ text: "◆ 节点 1～3", cls: "qg-milestone-legend" });
  legend.createSpan({ text: "● 实际日记（纵向排列）", cls: "qg-actual-legend" });
  legend.createSpan({ text: "点击日记名称查看详情", cls: "qg-legend-help" });

  const scroll = container.createDiv({ cls: "qg-gantt-scroll" });
  const canvas = scroll.createDiv({ cls: "qg-gantt-canvas" });
  canvas.style.minWidth = `${labelWidth + timelineWidth}px`;
  const header = canvas.createDiv({ cls: "qg-gantt-row qg-gantt-header" });
  header.style.gridTemplateColumns = columns;
  header.createDiv({ cls: "qg-gantt-label", text: "项目 / 单体" });
  const timelineHeader = header.createDiv({ cls: "qg-gantt-timeline" });
  setGrid(timelineHeader, state.ganttZoom, pixelsPerDay);
  for (const tick of ganttTicks(start, end, state.ganttZoom)) {
    const tickEl = timelineHeader.createDiv({ cls: "qg-gantt-tick", text: tick.label });
    tickEl.style.left = `${(tick.day - start) * pixelsPerDay}px`;
  }

  let activityBudget = Math.max(50, Math.min(context.settings.maxRows, mobile ? 150 : 500));
  let omittedActivities = 0;
  for (const row of rows) {
    const isProject = row.record.kind === "project";
    const collapsed = isProject && state.collapsedProjects.has(row.record.path);
    const activitiesExpanded = state.activityExpanded[row.record.path] ??
      (!isProject && !autoCollapseActivities);
    const visibleActivities = activitiesExpanded ? row.actual.slice(0, activityBudget) : [];
    activityBudget -= visibleActivities.length;
    const truncated = activitiesExpanded && visibleActivities.length < row.actual.length;
    omittedActivities += truncated ? row.actual.length - visibleActivities.length : 0;
    const activityRows = visibleActivities.length + (truncated ? 1 : 0);
    const rowEl = canvas.createDiv({
      cls: `qg-gantt-row ${isProject ? "qg-gantt-project-row" : "qg-gantt-unit-row"} ${state.ganttCompact ? "qg-gantt-compact" : ""}`,
    });
    rowEl.style.gridTemplateColumns = columns;
    rowEl.style.minHeight = `${ganttRowHeight(activityRows, activitiesExpanded, state.ganttCompact)}px`;
    const label = rowEl.createDiv({ cls: "qg-gantt-label" });
    const titleLine = label.createDiv({ cls: "qg-gantt-title-line" });
    if (isProject) {
      const toggle = titleLine.createEl("button", { text: collapsed ? "▸" : "▾", cls: "qg-gantt-toggle" });
      toggle.title = collapsed ? "展开项目下的单体" : "折叠项目下的单体";
      toggle.addEventListener("click", (event) => {
        event.stopPropagation();
        if (collapsed) state.collapsedProjects.delete(row.record.path);
        else state.collapsedProjects.add(row.record.path);
        context.rerender();
      });
    }
    const title = titleLine.createSpan({
      text: `${row.project ? "↳ " : ""}${!isProject && !row.project ? "未归属 · " : ""}${recordTitle(row.record)}`,
      cls: "qg-gantt-name",
    });
    title.title = row.record.name;
    title.addEventListener("click", () => context.openRecord(row.record));
    label.createDiv({ cls: "qg-gantt-meta", text: formatRange(scheduleRange(row.record)) });
    if (row.actual.length > 0) {
      const activityToggle = label.createEl("button", {
        text: `${activitiesExpanded ? "▾" : "▸"} ${row.actual.length} 篇实际记录`,
        cls: "qg-gantt-activity-toggle",
      });
      activityToggle.title = activitiesExpanded ? "折叠纵向日记明细" : "展开纵向日记明细";
      activityToggle.addEventListener("click", () => {
        state.activityExpanded[row.record.path] = !activitiesExpanded;
        context.rerender();
      });
    }

    const timeline = rowEl.createDiv({ cls: "qg-gantt-timeline" });
    setGrid(timeline, state.ganttZoom, pixelsPerDay);
    addTodayLine(timeline, start, pixelsPerDay);
    addScheduleBar(timeline, row.record, scheduleRange(row.record), start, pixelsPerDay, context);
    addDateMarkers(timeline, row, start, pixelsPerDay, context);
    addActivities(
      timeline,
      visibleActivities,
      row.actual.length,
      activitiesExpanded,
      state.ganttCompact,
      start,
      pixelsPerDay,
      context,
    );
  }

  const todayButton = container.querySelector<HTMLButtonElement>("[data-qg-today]");
  todayButton?.addEventListener("click", () => {
    scroll.scrollLeft = Math.max(0, (dayNumber(today()) - start) * pixelsPerDay - scroll.clientWidth / 2);
  });
  if (state.ganttZoom === "fit") scroll.scrollLeft = 0;
  if (context.units.length > visibleUnits.length || omittedActivities > 0) {
    const unitNote = context.units.length > visibleUnits.length
      ? `仅显示前 ${visibleUnits.length} 个单体，共 ${context.units.length} 个。`
      : "";
    const activityNote = omittedActivities > 0
      ? `为保持流畅，另有 ${omittedActivities} 篇展开的日记未渲染，可缩小筛选范围。`
      : "";
    container.createDiv({ cls: "qg-limit-note", text: `${unitNote}${activityNote}` });
  }
}

export function sortedActivities(records: NoteRecord[]): NoteRecord[] {
  return records
    .filter((record) => Boolean(parseDate(record.date)))
    .sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name, "zh-CN", { numeric: true }));
}

export function ganttRowHeight(activityRows: number, expanded: boolean, compact: boolean): number {
  const collapsedHeight = compact ? 64 : 82;
  if (!expanded || activityRows === 0) return collapsedHeight;
  const activityTop = compact ? 53 : 65;
  const lineHeight = compact ? 20 : 23;
  return activityTop + activityRows * lineHeight + 8;
}

function renderToolbar(
  context: UiContext,
  rows: GanttRow[],
  unassigned: number,
  autoCollapseActivities: boolean,
): void {
  const toolbar = context.container.createDiv({ cls: "qg-view-toolbar qg-gantt-toolbar" });
  const zoom = toolbar.createEl("select", { cls: "qg-compact-select" });
  for (const item of ZOOM_LABELS) zoom.createEl("option", { text: item.label, value: item.value });
  zoom.value = context.state.ganttZoom;
  zoom.addEventListener("change", () => {
    context.state.ganttZoom = zoom.value as GanttZoom;
    context.rerender();
  });
  const todayButton = toolbar.createEl("button", { text: "定位今天", cls: "qg-secondary-button" });
  todayButton.setAttribute("data-qg-today", "true");
  const expand = toolbar.createEl("button", { text: "全部展开", cls: "qg-secondary-button" });
  expand.title = "展开项目层级和实际日记";
  expand.addEventListener("click", () => {
    context.state.collapsedProjects.clear();
    for (const record of [...context.projects, ...context.units]) {
      context.state.activityExpanded[record.path] = true;
    }
    context.rerender();
  });
  const collapseActivities = toolbar.createEl("button", { text: "折叠记录", cls: "qg-secondary-button" });
  collapseActivities.addEventListener("click", () => {
    for (const record of [...context.projects, ...context.units]) {
      context.state.activityExpanded[record.path] = false;
    }
    context.rerender();
  });
  const collapse = toolbar.createEl("button", { text: "折叠项目", cls: "qg-secondary-button" });
  collapse.addEventListener("click", () => {
    for (const project of context.projects) context.state.collapsedProjects.add(project.path);
    context.rerender();
  });
  const compact = toolbar.createEl("label", { cls: "qg-check-label" });
  const checkbox = compact.createEl("input", { attr: { type: "checkbox" } });
  checkbox.checked = context.state.ganttCompact;
  compact.createSpan({ text: "紧凑行" });
  checkbox.addEventListener("change", () => {
    context.state.ganttCompact = checkbox.checked;
    context.rerender();
  });
  toolbar.createSpan({
    cls: "qg-toolbar-note",
    text: `${rows.length} 行${unassigned ? ` · ${unassigned} 个未归属单体` : ""}${autoCollapseActivities ? " · 记录较多，默认折叠明细" : ""}`,
  });
}

function filteredDailies(record: NoteRecord, context: UiContext, allowed: Set<string>): NoteRecord[] {
  return sortedActivities(relatedDailies(record, context.snapshot).filter((daily) => allowed.has(daily.path)));
}

function addScheduleBar(
  timeline: HTMLElement,
  record: NoteRecord,
  range: DateRange | null,
  start: number,
  width: number,
  context: UiContext,
): void {
  if (!range) return;
  const bar = timeline.createDiv({ cls: "qg-gantt-plan" });
  bar.style.left = `${(dayNumber(range.start) - start) * width}px`;
  bar.style.width = `${Math.max(4, (dayNumber(range.end) - dayNumber(range.start) + 1) * width)}px`;
  bar.title = `${recordTitle(record)}\n开始—结束：${formatRange(range)}`;
  bar.addEventListener("click", () => context.openRecord(record));
}

function addDateMarkers(
  timeline: HTMLElement,
  row: GanttRow,
  start: number,
  width: number,
  context: UiContext,
): void {
  for (const item of row.record.planDates) {
    const isMilestone = /^节点[123]$/.test(item.field);
    const isPlan = /^计划[123]$/.test(item.field);
    if (!isMilestone && !isPlan) continue;
    const event = rawText(row.record, `${item.field}事件`);
    const marker = timeline.createDiv({ cls: isMilestone ? "qg-gantt-milestone" : "qg-gantt-plan-dot" });
    marker.style.left = `${(dayNumber(item.date) - start + 0.5) * width - 4}px`;
    marker.title = `${item.field}：${item.date}${event ? `\n${event}` : ""}\n${recordTitle(row.record)}`;
    marker.addEventListener("click", () => context.openRecord(row.record));
  }
}

function addActivities(
  timeline: HTMLElement,
  activities: NoteRecord[],
  total: number,
  expanded: boolean,
  compact: boolean,
  start: number,
  width: number,
  context: UiContext,
): void {
  if (total === 0) return;
  const activityTop = compact ? 53 : 65;
  const lineHeight = compact ? 20 : 23;
  if (!expanded) {
    const summary = timeline.createDiv({
      cls: "qg-gantt-activity-summary",
      text: `${total} 篇日记已折叠`,
    });
    summary.style.top = `${compact ? 43 : 57}px`;
    return;
  }
  activities.forEach((daily, index) => {
    const item = timeline.createDiv({ cls: "qg-gantt-activity" });
    item.style.top = `${activityTop + index * lineHeight}px`;
    item.style.left = `${(dayNumber(daily.date) - start + 0.5) * width - 4}px`;
    item.createSpan({ cls: "qg-gantt-actual-dot" });
    const title = item.createEl("button", { text: daily.name, cls: "qg-gantt-activity-title" });
    title.title = `${daily.date}\n${daily.name}`;
    title.addEventListener("click", () => context.openRecord(daily));
  });
  if (activities.length < total) {
    const omitted = timeline.createDiv({
      cls: "qg-gantt-activity-summary",
      text: `另有 ${total - activities.length} 篇未渲染，请缩小筛选范围`,
    });
    omitted.style.top = `${activityTop + activities.length * lineHeight}px`;
    omitted.style.left = "8px";
  }
}

function addTodayLine(timeline: HTMLElement, start: number, width: number): void {
  const line = timeline.createDiv({ cls: "qg-gantt-today-line" });
  line.style.left = `${(dayNumber(today()) - start + 0.5) * width}px`;
  line.title = `今天 ${today()}`;
}

function getScale(zoom: GanttZoom, available: number): { dayWidth: number; padding: number; width: number } {
  if (zoom === "day") return { dayWidth: 34, padding: 3, width: available };
  if (zoom === "week") return { dayWidth: 15, padding: 7, width: available };
  if (zoom === "month") return { dayWidth: 6, padding: 15, width: available };
  if (zoom === "quarter") return { dayWidth: 2.5, padding: 30, width: available };
  if (zoom === "year") return { dayWidth: 0.85, padding: 60, width: available };
  return { dayWidth: 1, padding: 2, width: available };
}

function setGrid(timeline: HTMLElement, zoom: GanttZoom, width: number): void {
  const days = zoom === "day" ? 1 : zoom === "week" ? 7 : zoom === "month" ? 30 : zoom === "quarter" ? 90 : 365;
  timeline.style.backgroundSize = `${Math.max(8, days * width)}px 100%`;
}

function ganttTicks(start: number, end: number, zoom: GanttZoom): { day: number; label: string }[] {
  const ticks: { day: number; label: string }[] = [];
  let previousKey = "";
  for (let day = start; day <= end; day += 1) {
    const date = fromDayNumber(day);
    const year = Number(date.slice(0, 4));
    const month = Number(date.slice(5, 7));
    const weekDay = new Date(day * 86400000).getUTCDay();
    let key = date;
    let label = `${month}/${date.slice(8)}`;
    if (zoom === "week" || zoom === "fit") {
      key = `${year}-${Math.floor(day / 7)}`;
      label = `${month}/${date.slice(8)}`;
      if (weekDay !== 1 && day !== start) continue;
    } else if (zoom === "month") {
      key = date.slice(0, 7);
      label = key;
      if (!date.endsWith("-01") && day !== start) continue;
    } else if (zoom === "quarter") {
      key = `${year}-${Math.floor((month - 1) / 3)}`;
      label = `${year} Q${Math.floor((month - 1) / 3) + 1}`;
      if (!(date.endsWith("-01") && (month - 1) % 3 === 0) && day !== start) continue;
    } else if (zoom === "year") {
      key = String(year);
      label = key;
      if (!date.endsWith("-01-01") && day !== start) continue;
    }
    if (key === previousKey) continue;
    previousKey = key;
    ticks.push({ day, label });
  }
  return ticks;
}
