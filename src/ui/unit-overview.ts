import { NoteRecord } from "../model";
import {
  addBadge,
  addStatus,
  compareProjectNumbers,
  daysSince,
  emptyState,
  formatRange,
  isOverdue,
  lastActivity,
  limitNote,
  openSourceButton,
  rawText,
  recordTitle,
  relatedDailies,
  relatedProjects,
  relatedUnits,
  scheduleRange,
  today,
  upcomingDates,
} from "./common";
import { UiContext } from "./types";

export function renderUnitOverview(context: UiContext): void {
  const { container, units, state } = context;
  if (units.length === 0) {
    emptyState(context, "没有符合筛选条件的子项。可清空筛选后重试。");
    return;
  }

  if (!state.overviewUnitPath) {
    renderUnitGallery(context);
    return;
  }

  const unit = units.find((item) => item.path === state.overviewUnitPath);
  if (!unit) {
    emptyState(context, "所选子项不符合当前的其他筛选条件。");
    return;
  }

  const projectPaths = new Set(context.projects.map((item) => item.path));
  const projects = relatedProjects(unit, context.snapshot).filter((project) => projectPaths.has(project.path));
  const dailyPaths = new Set(context.dailies.map((item) => item.path));
  const dailies = relatedDailies(unit, context.snapshot).filter((daily) => dailyPaths.has(daily.path));
  const recent = dailies[0]?.date ?? "";
  const overdue = isOverdue(unit);

  const heading = container.createDiv({ cls: "qg-overview-heading" });
  const title = heading.createDiv();
  title.createEl("h2", { text: recordTitle(unit) });
  title.createDiv({
    cls: "qg-muted",
    text: [rawText(unit, "项目编号"), unit.stage, rawText(unit, "负责人"), unit.projects.join("、")]
      .filter(Boolean)
      .join(" · "),
  });
  const actions = heading.createDiv({ cls: "qg-inline-actions" });
  const allUnits = actions.createEl("button", { text: "返回子项总览", cls: "qg-secondary-button" });
  allUnits.addEventListener("click", () => context.selectUnit(""));
  const details = actions.createEl("button", { text: "子项详情", cls: "qg-secondary-button" });
  details.addEventListener("click", () => context.openRecord(unit));
  openSourceButton(actions, context, unit);

  const metrics = container.createDiv({ cls: "qg-metric-grid" });
  addMetric(metrics, "关联项目", String(projects.length), projects.map(recordTitle).join("、") || "暂无关联项目");
  addMetric(metrics, "工作记录", String(dailies.length), recent ? `最近 ${recent}` : "暂无工作记录");
  addMetric(metrics, "计划区间", formatRange(scheduleRange(unit)), "仅取开始时间与结束时间");
  addMetric(
    metrics,
    "逾期计划 / 节点",
    overdue ? "有" : "无",
    overdue ? "存在已过期的未完成计划或节点" : "未发现逾期计划或节点",
    overdue ? "warning" : "",
  );

  if (recent && daysSince(recent) > 30) {
    container.createDiv({
      cls: "qg-info-banner",
      text: `该子项超过 30 天无工作记录（最近：${recent}）。这只是记录活跃度提示，不代表子项状态。`,
    });
  }

  const columns = container.createDiv({ cls: "qg-overview-columns" });
  const left = columns.createDiv({ cls: "qg-overview-main" });
  const right = columns.createDiv({ cls: "qg-overview-side" });
  renderProjects(left, context, projects);
  renderRecent(right, context, dailies);
  renderUpcoming(right, context, unit);
}

function renderUnitGallery(context: UiContext): void {
  context.container.createDiv({
    cls: "qg-view-intro",
    text: "点击子项卡片进入子项总览；顶部子项筛选会联动项目、看板、Gantt 和表格。",
  });
  const visible = [...context.units].sort(compareProjectNumbers).slice(0, context.settings.maxRows);
  const grid = context.container.createDiv({ cls: "qg-project-gallery qg-unit-gallery" });
  for (const unit of visible) {
    const projects = relatedProjects(unit, context.snapshot);
    const dailies = relatedDailies(unit, context.snapshot);
    const recent = dailies[0]?.date ?? "";
    const card = grid.createDiv({ cls: "qg-project-card qg-unit-card", attr: { tabindex: "0" } });
    card.addEventListener("click", () => context.selectUnit(unit.path));
    card.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") context.selectUnit(unit.path);
    });
    const top = card.createDiv({ cls: "qg-card-heading" });
    top.createEl("h3", { text: recordTitle(unit) });
    addStatus(top, unit);
    const badges = card.createDiv({ cls: "qg-badges" });
    addBadge(badges, unit.stage);
    addBadge(badges, rawText(unit, "负责人"));
    card.createDiv({
      cls: "qg-project-numbers",
      text: `${projects.length} 个项目  ·  ${dailies.length} 篇工作记录`,
    });
    card.createDiv({ cls: "qg-card-date", text: `项目编号：${rawText(unit, "项目编号") || "未填写"}` });
    card.createDiv({
      cls: "qg-card-date",
      text: `所属项目：${projects.map(recordTitle).join("、") || "未关联"}`,
    });
    card.createDiv({ cls: "qg-card-date", text: `计划：${formatRange(scheduleRange(unit))}` });
    card.createDiv({ cls: "qg-card-date", text: `最近活动：${recent || "暂无记录"}` });
    const footer = card.createDiv({ cls: "qg-card-footer" });
    const detail = footer.createEl("button", { text: "查看详情", cls: "qg-text-button" });
    detail.addEventListener("click", (event) => {
      event.stopPropagation();
      context.openRecord(unit);
    });
    openSourceButton(footer, context, unit);
  }
  limitNote(context, context.units.length, visible.length);
}

function renderProjects(parent: HTMLElement, context: UiContext, projects: NoteRecord[]): void {
  const section = parent.createEl("section", { cls: "qg-panel" });
  const heading = section.createDiv({ cls: "qg-panel-heading" });
  heading.createEl("h3", { text: "关联项目" });
  heading.createSpan({ text: `${projects.length} 个`, cls: "qg-muted" });
  if (projects.length === 0) {
    section.createDiv({ cls: "qg-panel-empty", text: "当前筛选下没有关联项目。" });
    return;
  }
  const list = section.createDiv({ cls: "qg-unit-list" });
  const visibleUnitPaths = new Set(context.units.map((unit) => unit.path));
  for (const project of [...projects].sort(compareProjectNumbers)) {
    const item = list.createDiv({ cls: "qg-unit-list-item", attr: { tabindex: "0" } });
    item.addEventListener("click", () => context.openRecord(project));
    item.addEventListener("keydown", (event) => {
      if (event.key === "Enter") context.openRecord(project);
    });
    const main = item.createDiv({ cls: "qg-unit-list-main" });
    main.createDiv({ cls: "qg-unit-list-title", text: recordTitle(project) });
    main.createDiv({
      cls: "qg-muted",
      text: [rawText(project, "项目编号"), project.stage, rawText(project, "负责人"), formatRange(scheduleRange(project))]
        .filter(Boolean)
        .join(" · "),
    });
    const childUnits = relatedUnits(project, context.snapshot)
      .filter((unit) => visibleUnitPaths.has(unit.path))
      .sort(compareProjectNumbers);
    if (childUnits.length > 0) {
      main.createDiv({ cls: "qg-muted", text: `子项笔记：${childUnits.map(recordTitle).join("、")}` });
    }
    const side = item.createDiv({ cls: "qg-unit-list-side" });
    addStatus(side, project);
    side.createDiv({ cls: "qg-muted", text: `最近 ${lastActivity(project, context.snapshot) || "无记录"}` });
  }
}

function renderRecent(parent: HTMLElement, context: UiContext, dailies: NoteRecord[]): void {
  const section = parent.createEl("section", { cls: "qg-panel" });
  section.createEl("h3", { text: "最近工作记录" });
  if (dailies.length === 0) {
    section.createDiv({ cls: "qg-panel-empty", text: "暂无符合筛选条件的工作记录。" });
    return;
  }
  for (const daily of dailies.slice(0, 10)) {
    const item = section.createEl("button", { cls: "qg-activity-item" });
    item.createSpan({ text: daily.date || "无日期", cls: "qg-activity-date" });
    item.createSpan({ text: daily.name, cls: "qg-activity-title" });
    item.addEventListener("click", () => context.openRecord(daily));
  }
}

function renderUpcoming(parent: HTMLElement, context: UiContext, unit: NoteRecord): void {
  const section = parent.createEl("section", { cls: "qg-panel" });
  section.createEl("h3", { text: "即将到来的计划与节点" });
  const items = upcomingDates(unit).filter((item) => item.date >= today()).slice(0, 12);
  if (items.length === 0) {
    section.createDiv({ cls: "qg-panel-empty", text: "没有今天或之后的计划、节点。" });
    return;
  }
  for (const item of items) {
    const button = section.createEl("button", { cls: "qg-upcoming-item" });
    button.createSpan({ text: item.date, cls: "qg-activity-date" });
    const text = button.createSpan();
    text.createEl("strong", { text: item.label });
    if (item.event) text.createDiv({ cls: "qg-muted", text: item.event });
    button.addEventListener("click", () => context.openRecord(unit));
  }
}

function addMetric(
  parent: HTMLElement,
  label: string,
  value: string,
  note: string,
  tone = "",
): void {
  const metric = parent.createDiv({ cls: `qg-metric ${tone ? `qg-metric-${tone}` : ""}` });
  metric.createDiv({ cls: "qg-metric-label", text: label });
  metric.createDiv({ cls: "qg-metric-value", text: value });
  metric.createDiv({ cls: "qg-metric-note", text: note });
}
