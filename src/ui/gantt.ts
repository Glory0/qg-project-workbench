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
import { GanttViewport, GanttZoom, UiContext } from "./types";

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
  const activityCache = new Map<string, NoteRecord[]>();
  const activitiesFor = (record: NoteRecord): NoteRecord[] => {
    const cached = activityCache.get(record.path);
    if (cached) return cached;
    const activities = filteredDailies(record, context, dailyPaths);
    activityCache.set(record.path, activities);
    return activities;
  };
  const visibleUnits = context.units.slice(0, context.settings.maxRows);
  const assigned = new Set<string>();
  const renderedUnits = new Set<string>();
  const rows: GanttRow[] = [];

  for (const project of context.projects) {
    for (const path of context.snapshot.projectUnits.get(project.path) ?? []) assigned.add(path);
  }
  for (const project of context.projects) {
    rows.push({ record: project, actual: activitiesFor(project) });
    if (state.collapsedProjects.has(project.path)) continue;
    const unitPaths = context.snapshot.projectUnits.get(project.path) ?? new Set<string>();
    for (const unit of visibleUnits) {
      if (!unitPaths.has(unit.path) || renderedUnits.has(unit.path)) continue;
      renderedUnits.add(unit.path);
      rows.push({ record: unit, project, actual: activitiesFor(unit) });
    }
  }
  const unassigned = visibleUnits.filter((unit) => !assigned.has(unit.path));
  for (const unit of unassigned) {
    if (renderedUnits.has(unit.path)) continue;
    renderedUnits.add(unit.path);
    rows.push({ record: unit, actual: activitiesFor(unit) });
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
    (total, unit) => total + activitiesFor(unit).length,
    0,
  );
  const autoCollapseActivities = unitActivityCount > context.settings.maxRows;
  const zoomSelect = renderToolbar(context, rows, unassigned.length, autoCollapseActivities);
  const labelWidth = mobile ? 170 : 270;
  const scale = getScale(state.ganttZoom, Math.max(420, container.clientWidth - labelWidth - 5));
  const start = dayNumber(bounds.start) - scale.padding;
  const end = dayNumber(bounds.end) + scale.padding;
  const days = Math.max(1, end - start + 1);
  const dayWidth = state.ganttZoom === "fit" ? Math.max(0.25, scale.width / days) : scale.dayWidth;
  const timelineWidth = Math.max(mobile ? 420 : 520, Math.ceil(days * dayWidth));
  const pixelsPerDay = timelineWidth / days;
  const columns = `${labelWidth}px ${timelineWidth}px`;
  const tickLayout: GanttTickLayout = state.ganttZoom === "fit"
    ? fitGanttTicks(start, end, timelineWidth)
    : { zoom: state.ganttZoom, ticks: ganttTicks(start, end, state.ganttZoom) };
  const { zoom: tickZoom, ticks } = tickLayout;

  const legend = container.createDiv({ cls: "qg-gantt-legend" });
  legend.createSpan({ text: "━ 开始—结束", cls: "qg-plan-legend" });
  legend.createSpan({ text: "● 计划 1～3", cls: "qg-plan-dot-legend" });
  legend.createSpan({ text: "◆ 节点 1～3", cls: "qg-milestone-legend" });
  legend.createSpan({ text: "● 实际日记（纵向排列）", cls: "qg-actual-legend" });
  legend.createSpan({
    text: state.ganttZoom === "fit" ? "适应宽度：自动稀疏刻度 · 点击日记名称查看详情" : "点击日记名称查看详情",
    cls: "qg-legend-help",
  });

  const frame = container.createDiv({ cls: "qg-gantt-frame" });
  const scroll = frame.createDiv({ cls: "qg-gantt-scroll" });
  const canvas = scroll.createDiv({ cls: "qg-gantt-canvas" });
  canvas.style.minWidth = `${labelWidth + timelineWidth}px`;
  addPeriodBands(canvas, ganttTicks(start, end, tickZoom), labelWidth, start, end, pixelsPerDay);
  const header = canvas.createDiv({ cls: "qg-gantt-row qg-gantt-header" });
  header.style.gridTemplateColumns = columns;
  header.createDiv({ cls: "qg-gantt-label", text: "项目 / 单体" });
  const timelineHeader = header.createDiv({ cls: "qg-gantt-timeline" });
  setGrid(timelineHeader, tickZoom, pixelsPerDay);
  for (let index = 0; index < ticks.length; index += 1) {
    const tick = ticks[index];
    const weekClass = tickZoom === "week" ? " qg-gantt-week-tick" : "";
    const tickEl = timelineHeader.createDiv({
      cls: `qg-gantt-tick${tickToneClasses(tick)}${weekClass}`,
      text: tick.label,
    });
    tickEl.style.left = `${(tick.day - start) * pixelsPerDay}px`;
    const nextDay = ticks[index + 1]?.day ?? end + 1;
    tickEl.style.width = `${Math.max(1, (nextDay - tick.day) * pixelsPerDay)}px`;
  }

  const activityAnchors: ActivityAnchor[] = [];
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
    const rowHeight = ganttRowHeight(activityRows, activitiesExpanded, state.ganttCompact);
    const rowEl = canvas.createDiv({
      cls: `qg-gantt-row ${isProject ? "qg-gantt-project-row" : "qg-gantt-unit-row"} ${state.ganttCompact ? "qg-gantt-compact" : ""}`,
    });
    rowEl.style.gridTemplateColumns = columns;
    rowEl.style.minHeight = `${rowHeight}px`;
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
    setGrid(timeline, tickZoom, pixelsPerDay);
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
      activityAnchors,
    );
  }

  const activityPositions = measureActivityPositions(canvas, activityAnchors);
  addOverflowIndicators(frame, scroll, labelWidth, activityPositions);
  const viewportWidth = () => Math.max(0, scroll.clientWidth - labelWidth);
  zoomSelect.addEventListener("change", () => {
    state.ganttViewport = captureGanttViewport(
      scroll.scrollLeft,
      scroll.scrollTop,
      viewportWidth(),
      start,
      pixelsPerDay,
    );
    state.ganttZoom = zoomSelect.value as GanttZoom;
    context.rerender();
  });
  const todayButton = container.querySelector<HTMLButtonElement>("[data-qg-today]");
  todayButton?.addEventListener("click", () => {
    scroll.scrollLeft = Math.max(0, (dayNumber(today()) - start) * pixelsPerDay - viewportWidth() / 2);
  });
  const pendingViewport = state.ganttViewport;
  const pendingScroll = state.ganttScroll;
  if (pendingViewport) {
    state.ganttViewport = null;
    state.ganttScroll = null;
    scroll.scrollLeft = restoreGanttScrollLeft(pendingViewport, start, pixelsPerDay, viewportWidth());
    scroll.scrollTop = clampGanttScrollOffset(pendingViewport.scrollTop, scroll.scrollHeight, scroll.clientHeight);
  } else if (pendingScroll) {
    state.ganttScroll = null;
    scroll.scrollLeft = clampGanttScrollOffset(pendingScroll.left, scroll.scrollWidth, scroll.clientWidth);
    scroll.scrollTop = clampGanttScrollOffset(pendingScroll.top, scroll.scrollHeight, scroll.clientHeight);
  } else if (state.ganttZoom === "fit") {
    scroll.scrollLeft = 0;
  }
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

export function captureGanttViewport(
  scrollLeft: number,
  scrollTop: number,
  viewportWidth: number,
  start: number,
  pixelsPerDay: number,
): GanttViewport {
  return {
    anchorDay: start + (scrollLeft + Math.max(0, viewportWidth) / 2) / Math.max(0.0001, pixelsPerDay),
    anchorRatio: 0.5,
    scrollTop,
  };
}

export function restoreGanttScrollLeft(
  viewport: GanttViewport,
  start: number,
  pixelsPerDay: number,
  viewportWidth: number,
): number {
  return Math.max(
    0,
    (viewport.anchorDay - start) * pixelsPerDay - Math.max(0, viewportWidth) * viewport.anchorRatio,
  );
}

export function clampGanttScrollOffset(offset: number, contentSize: number, viewportSize: number): number {
  return Math.min(Math.max(0, offset), Math.max(0, contentSize - viewportSize));
}

export function ganttRowHeight(activityRows: number, expanded: boolean, compact: boolean): number {
  const collapsedHeight = compact ? 52 : 82;
  if (!expanded || activityRows === 0) return collapsedHeight;
  const activityTop = compact ? 44 : 65;
  const lineHeight = compact ? 18 : 23;
  return activityTop + activityRows * lineHeight + (compact ? 6 : 8);
}

export interface ActivityPosition {
  x: number;
  y: number;
  title: string;
}

export interface ActivityAnchor {
  x: number;
  title: string;
  dot: HTMLElement;
}

export function measureActivityPositions(
  canvas: HTMLElement,
  anchors: ActivityAnchor[],
): ActivityPosition[] {
  if (anchors.length === 0) return [];
  const canvasTop = canvas.getBoundingClientRect().top;
  return anchors.map((anchor) => {
    const dot = anchor.dot.getBoundingClientRect();
    return {
      x: anchor.x,
      y: dot.top + dot.height / 2 - canvasTop,
      title: anchor.title,
    };
  });
}

export interface VisibleActivityOverflow extends ActivityPosition {
  side: "left" | "right";
}

export function getVisibleActivityOverflow(
  positions: ActivityPosition[],
  horizontalStart: number,
  horizontalEnd: number,
  verticalStart: number,
  verticalEnd: number,
): VisibleActivityOverflow[] {
  const result: VisibleActivityOverflow[] = [];
  for (const position of positions) {
    if (position.y < verticalStart || position.y > verticalEnd) continue;
    if (position.x < horizontalStart) result.push({ ...position, side: "left" });
    else if (position.x > horizontalEnd) result.push({ ...position, side: "right" });
  }
  return result;
}

function renderToolbar(
  context: UiContext,
  rows: GanttRow[],
  unassigned: number,
  autoCollapseActivities: boolean,
): HTMLSelectElement {
  const toolbar = context.container.createDiv({ cls: "qg-view-toolbar qg-gantt-toolbar" });
  const zoom = toolbar.createEl("select", { cls: "qg-compact-select" });
  for (const item of ZOOM_LABELS) zoom.createEl("option", { text: item.label, value: item.value });
  zoom.value = context.state.ganttZoom;
  const todayButton = toolbar.createEl("button", { text: "定位今天", cls: "qg-secondary-button" });
  todayButton.setAttribute("data-qg-today", "true");
  const setActivities = (expanded: boolean) => {
    for (const record of [...context.projects, ...context.units]) {
      context.state.activityExpanded[record.path] = expanded;
    }
  };
  const expandAll = toolbar.createEl("button", { text: "全部展开", cls: "qg-secondary-button" });
  expandAll.title = "展开项目层级和实际日记";
  expandAll.addEventListener("click", () => {
    context.state.collapsedProjects.clear();
    setActivities(true);
    context.rerender();
  });
  const collapseAll = toolbar.createEl("button", { text: "全部折叠", cls: "qg-secondary-button" });
  collapseAll.title = "折叠项目层级和实际日记";
  collapseAll.addEventListener("click", () => {
    for (const project of context.projects) context.state.collapsedProjects.add(project.path);
    setActivities(false);
    context.rerender();
  });
  const expand = toolbar.createEl("button", { text: "展开项目", cls: "qg-secondary-button" });
  expand.addEventListener("click", () => {
    context.state.collapsedProjects.clear();
    context.rerender();
  });
  const collapse = toolbar.createEl("button", { text: "折叠项目", cls: "qg-secondary-button" });
  collapse.addEventListener("click", () => {
    for (const project of context.projects) context.state.collapsedProjects.add(project.path);
    context.rerender();
  });
  const expandActivities = toolbar.createEl("button", { text: "展开记录", cls: "qg-secondary-button" });
  expandActivities.addEventListener("click", () => {
    setActivities(true);
    context.rerender();
  });
  const collapseActivities = toolbar.createEl("button", { text: "折叠记录", cls: "qg-secondary-button" });
  collapseActivities.addEventListener("click", () => {
    setActivities(false);
    context.rerender();
  });
  const compact = toolbar.createEl("label", {
    cls: "qg-check-label",
    attr: { title: "缩小行高、隐藏左侧计划日期，并压缩日记间距" },
  });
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
  return zoom;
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
  anchors: ActivityAnchor[],
): void {
  if (total === 0) return;
  const activityTop = compact ? 44 : 65;
  const lineHeight = compact ? 18 : 23;
  if (!expanded) {
    const summary = timeline.createDiv({
      cls: "qg-gantt-activity-summary",
      text: `${total} 篇日记已折叠`,
    });
    summary.style.top = `${compact ? 36 : 57}px`;
    return;
  }
  activities.forEach((daily, index) => {
    const position = (dayNumber(daily.date) - start + 0.5) * width;
    const item = timeline.createDiv({ cls: "qg-gantt-activity" });
    item.style.top = `${activityTop + index * lineHeight}px`;
    item.style.left = `${position - 4}px`;
    const dot = item.createSpan({ cls: "qg-gantt-actual-dot" });
    anchors.push({ x: position, title: daily.name, dot });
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

function addOverflowIndicators(
  frame: HTMLElement,
  scroll: HTMLElement,
  labelWidth: number,
  positions: ActivityPosition[],
): void {
  if (positions.length === 0) return;
  const pool: HTMLButtonElement[] = [];
  let scheduled = false;
  const locate = (target: ActivityPosition) => {
    const viewportWidth = Math.max(0, scroll.clientWidth - labelWidth);
    scroll.scrollTo({
      left: Math.max(0, target.x - viewportWidth / 2),
      top: Math.max(0, target.y - scroll.clientHeight / 2),
      behavior: "smooth",
    });
  };
  const update = () => {
    scheduled = false;
    const overflow = getVisibleActivityOverflow(
      positions,
      scroll.scrollLeft,
      scroll.scrollLeft + Math.max(0, scroll.clientWidth - labelWidth),
      scroll.scrollTop + 40,
      scroll.scrollTop + scroll.clientHeight,
    );
    overflow.forEach((item, index) => {
      let button = pool[index];
      if (!button) {
        button = frame.createEl("button", {
          cls: "qg-gantt-overflow-dot",
          attr: { type: "button" },
        });
        pool.push(button);
      }
      const sideName = item.side === "left" ? "左侧" : "右侧";
      const text = `${sideName}未显示：${item.title}，点击定位`;
      button.hidden = false;
      button.classList.toggle("qg-gantt-overflow-left", item.side === "left");
      button.classList.toggle("qg-gantt-overflow-right", item.side === "right");
      button.style.left = item.side === "left" ? `${labelWidth + 10}px` : "";
      button.style.right = item.side === "right" ? "12px" : "";
      button.style.top = `${item.y - scroll.scrollTop}px`;
      button.title = text;
      button.setAttribute("aria-label", text);
      button.onclick = () => locate(item);
    });
    for (let index = overflow.length; index < pool.length; index += 1) pool[index].hidden = true;
  };
  const scheduleUpdate = () => {
    if (scheduled) return;
    scheduled = true;
    window.requestAnimationFrame(update);
  };
  scroll.addEventListener("scroll", scheduleUpdate, { passive: true });
  window.requestAnimationFrame(update);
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

export type GanttTickZoom = Exclude<GanttZoom, "fit">;
export type GanttTickTone = "" | "weekend" | "alternate";

export interface GanttTick {
  day: number;
  label: string;
  tone: GanttTickTone;
  monthAlternate: boolean;
  monthStart: boolean;
}

export interface GanttTickLayout {
  zoom: GanttTickZoom;
  ticks: GanttTick[];
}

function tickToneClasses(tick: GanttTick): string {
  const toneClass = tick.tone === "weekend"
    ? " qg-gantt-weekend"
    : tick.tone === "alternate" ? " qg-gantt-tick-alt" : "";
  return `${toneClass}${tick.monthAlternate ? " qg-gantt-month-alt" : ""}${tick.monthStart ? " qg-gantt-month-start" : ""}`;
}

function addPeriodBands(
  canvas: HTMLElement,
  ticks: GanttTick[],
  labelWidth: number,
  start: number,
  end: number,
  pixelsPerDay: number,
): void {
  for (let index = 0; index < ticks.length; index += 1) {
    const tick = ticks[index];
    if (!tick.tone && !tick.monthAlternate && !tick.monthStart) continue;
    const band = canvas.createDiv({ cls: `qg-gantt-band${tickToneClasses(tick)}` });
    band.style.left = `${labelWidth + (tick.day - start) * pixelsPerDay}px`;
    const nextDay = ticks[index + 1]?.day ?? end + 1;
    band.style.width = `${Math.max(1, (nextDay - tick.day) * pixelsPerDay)}px`;
  }
}

const TICK_LABEL_WIDTH: Record<GanttTickZoom, number> = {
  day: 36,
  week: 115,
  month: 72,
  quarter: 80,
  year: 52,
};

function setGrid(timeline: HTMLElement, zoom: GanttTickZoom, width: number): void {
  const days = zoom === "day" ? 1 : zoom === "week" ? 7 : zoom === "month" ? 30 : zoom === "quarter" ? 90 : 365;
  timeline.style.backgroundSize = `${Math.max(8, days * width)}px 100%`;
}

export function isoWeekNumber(date: string): number {
  const target = new Date(`${date}T00:00:00Z`);
  target.setUTCDate(target.getUTCDate() + 4 - (target.getUTCDay() || 7));
  const yearStart = Date.UTC(target.getUTCFullYear(), 0, 1);
  return Math.ceil(((target.getTime() - yearStart) / 86400000 + 1) / 7);
}

function isoWeekOrdinal(date: string): number {
  const thursday = new Date(`${date}T00:00:00Z`);
  thursday.setUTCDate(thursday.getUTCDate() + 4 - (thursday.getUTCDay() || 7));
  return thursday.getUTCFullYear() * 53 + isoWeekNumber(date);
}

export function ganttTicks(start: number, end: number, zoom: GanttTickZoom): GanttTick[] {
  const ticks: GanttTick[] = [];
  for (let day = start; day <= end; day += 1) {
    const date = fromDayNumber(day);
    const year = Number(date.slice(0, 4));
    const month = Number(date.slice(5, 7));
    const weekDay = new Date(day * 86400000).getUTCDay();
    let label = `${month}/${date.slice(8)}`;
    let tone: GanttTickTone = weekDay === 0 || weekDay === 6 ? "weekend" : "";
    let monthAlternate = false;
    let monthStart = false;
    if (zoom === "week") {
      if (weekDay !== 1 && day !== start) continue;
      label = `${date.slice(0, 4)}/${month}/${date.slice(8)}\n第${isoWeekNumber(date)}周`;
      tone = isoWeekOrdinal(date) % 2 === 0 ? "alternate" : "";
      monthAlternate = (year * 12 + month - 1) % 2 === 0;
      monthStart = day === start || date.slice(0, 7) !== fromDayNumber(day + 6).slice(0, 7);
    } else if (zoom === "month") {
      if (!date.endsWith("-01") && day !== start) continue;
      label = date.slice(0, 7);
      tone = (year * 12 + month - 1) % 2 === 0 ? "alternate" : "";
    } else if (zoom === "quarter") {
      if (!(date.endsWith("-01") && (month - 1) % 3 === 0) && day !== start) continue;
      const quarter = Math.floor((month - 1) / 3);
      label = `${year} Q${quarter + 1}`;
      tone = (year * 4 + quarter) % 2 === 0 ? "alternate" : "";
    } else if (zoom === "year") {
      if (!date.endsWith("-01-01") && day !== start) continue;
      label = String(year);
      tone = year % 2 === 0 ? "alternate" : "";
    }
    ticks.push({ day, label, tone, monthAlternate, monthStart });
  }
  return ticks;
}

export function thinGanttTicks(
  ticks: GanttTick[],
  pixelsPerDay: number,
  minSpacing: number,
): GanttTick[] {
  if (ticks.length === 0) return [];
  const result = [ticks[0]];
  let previousDay = ticks[0].day;
  for (const tick of ticks.slice(1)) {
    if ((tick.day - previousDay) * pixelsPerDay < minSpacing) continue;
    result.push(tick);
    previousDay = tick.day;
  }
  return result;
}

export function fitGanttTicks(start: number, end: number, timelineWidth: number): GanttTickLayout {
  const pixelsPerDay = timelineWidth / Math.max(1, end - start + 1);
  for (const zoom of ["day", "week", "month", "quarter"] as const) {
    const ticks = ganttTicks(start, end, zoom);
    const thinned = thinGanttTicks(ticks, pixelsPerDay, TICK_LABEL_WIDTH[zoom]);
    if (thinned.length === ticks.length) return { zoom, ticks };
  }
  return {
    zoom: "year",
    ticks: thinGanttTicks(ganttTicks(start, end, "year"), pixelsPerDay, TICK_LABEL_WIDTH.year),
  };
}
