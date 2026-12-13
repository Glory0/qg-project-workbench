import { NoteRecord } from "../model";
import {
  addBadge,
  addStatus,
  compareProjectNumbers,
  daysSince,
  emptyState,
  formatRange,
  isComplete,
  isOverdue,
  lastActivity,
  limitNote,
  openSourceButton,
  rawText,
  recordTitle,
  relatedDailies,
  relatedUnits,
  scheduleRange,
  today,
  upcomingDates,
} from "./common";
import { UiContext } from "./types";

export function renderOverview(context: UiContext): void {
  const { container, projects, state } = context;
  if (projects.length === 0) {
    emptyState(context, "没有符合筛选条件的项目。可清空筛选后重试。");
    return;
  }

  if (!state.overviewProjectPath) {
    renderProjectGallery(context);
    return;
  }

  const project = projects.find((item) => item.path === state.overviewProjectPath);
  if (!project) {
    emptyState(context, "所选项目不符合当前的其他筛选条件。");
    return;
  }

  const units = relatedUnits(project, context.snapshot).filter((unit) =>
    context.units.some((item) => item.path === unit.path),
  );
  const dailyPaths = new Set(context.dailies.map((item) => item.path));
  const dailies = relatedDailies(project, context.snapshot).filter((daily) => dailyPaths.has(daily.path));
  const completed = units.filter(isComplete).length;
  const risks = units.filter(isOverdue);
  const recent = dailies[0]?.date ?? "";

  const heading = container.createDiv({ cls: "qg-overview-heading" });
  const title = heading.createDiv();
  title.createEl("h2", { text: recordTitle(project) });
  title.createDiv({
    cls: "qg-muted",
    text: [project.stage, rawText(project, "负责人"), project.name].filter(Boolean).join(" · "),
  });
  const actions = heading.createDiv({ cls: "qg-inline-actions" });
  const allProjects = actions.createEl("button", { text: "返回项目总览", cls: "qg-secondary-button" });
  allProjects.addEventListener("click", () => context.selectProject(""));
  const details = actions.createEl("button", { text: "项目详情", cls: "qg-secondary-button" });
  details.addEventListener("click", () => context.openRecord(project));
  openSourceButton(actions, context, project);

  const metrics = container.createDiv({ cls: "qg-metric-grid" });
  addMetric(metrics, "关联单体", String(units.length), `${completed} 个已完成`);
  addMetric(metrics, "工作记录", String(dailies.length), recent ? `最近 ${recent}` : "暂无工作记录");
  addMetric(metrics, "计划区间", formatRange(scheduleRange(project)), "仅取开始时间与结束时间");
  addMetric(
    metrics,
    "逾期计划 / 节点",
    String(risks.length),
    risks.length ? "按当前日期检查，未完成单体" : "未发现逾期计划或节点",
    risks.length ? "warning" : "",
  );

  if (recent && daysSince(recent) > 30) {
    container.createDiv({
      cls: "qg-info-banner",
      text: `该项目超过 30 天无工作记录（最近：${recent}）。这只是记录活跃度提示，不代表项目状态。`,
    });
  }

  const columns = container.createDiv({ cls: "qg-overview-columns" });
  const left = columns.createDiv({ cls: "qg-overview-main" });
  const right = columns.createDiv({ cls: "qg-overview-side" });
  renderUnits(left, context, units);
  renderRecent(right, context, dailies);
  renderUpcoming(right, context, [project, ...units]);
  renderStatusDistribution(right, units);
}

function renderProjectGallery(context: UiContext): void {
  context.container.createDiv({
    cls: "qg-view-intro",
    text: "点击项目卡片进入项目总览；所有视图共用顶部项目、阶段、状态和日期筛选。",
  });
  const visible = context.projects.slice(0, context.settings.maxRows);
  const grid = context.container.createDiv({ cls: "qg-project-gallery" });
  for (const project of visible) {
    const units = relatedUnits(project, context.snapshot);
    const dailies = relatedDailies(project, context.snapshot);
    const recent = dailies[0]?.date ?? "";
    const card = grid.createDiv({ cls: "qg-project-card", attr: { tabindex: "0" } });
    card.addEventListener("click", () => context.selectProject(project.path));
    card.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") context.selectProject(project.path);
    });
    const top = card.createDiv({ cls: "qg-card-heading" });
    top.createEl("h3", { text: recordTitle(project) });
    addStatus(top, project);
    const badges = card.createDiv({ cls: "qg-badges" });
    addBadge(badges, project.stage);
    addBadge(badges, rawText(project, "负责人"));
    card.createDiv({
      cls: "qg-project-numbers",
      text: `${units.length} 个单体  ·  ${dailies.length} 篇工作记录`,
    });
    card.createDiv({ cls: "qg-card-date", text: `计划：${formatRange(scheduleRange(project))}` });
    card.createDiv({ cls: "qg-card-date", text: `最近活动：${recent || "暂无记录"}` });
    const footer = card.createDiv({ cls: "qg-card-footer" });
    const detail = footer.createEl("button", { text: "查看详情", cls: "qg-text-button" });
    detail.addEventListener("click", (event) => {
      event.stopPropagation();
      context.openRecord(project);
    });
    openSourceButton(footer, context, project);
  }
  limitNote(context, context.projects.length, visible.length);
}

function renderUnits(parent: HTMLElement, context: UiContext, units: NoteRecord[]): void {
  const section = parent.createEl("section", { cls: "qg-panel" });
  const heading = section.createDiv({ cls: "qg-panel-heading" });
  heading.createEl("h3", { text: "单体清单" });
  heading.createSpan({ text: `${units.length} 个`, cls: "qg-muted" });
  if (units.length === 0) {
    section.createDiv({ cls: "qg-panel-empty", text: "当前筛选下没有关联单体。" });
    return;
  }
  const list = section.createDiv({ cls: "qg-unit-list" });
  const sortedUnits = [...units].sort(compareProjectNumbers);
  for (const unit of sortedUnits.slice(0, context.settings.maxRows)) {
    const item = list.createDiv({ cls: "qg-unit-list-item", attr: { tabindex: "0" } });
    item.addEventListener("click", () => context.openRecord(unit));
    item.addEventListener("keydown", (event) => {
      if (event.key === "Enter") context.openRecord(unit);
    });
    const main = item.createDiv({ cls: "qg-unit-list-main" });
    main.createDiv({ cls: "qg-unit-list-title", text: recordTitle(unit) });
    main.createDiv({
      cls: "qg-muted",
      text: [rawText(unit, "项目编号"), unit.stage, rawText(unit, "负责人"), formatRange(scheduleRange(unit))]
        .filter(Boolean)
        .join(" · "),
    });
    const side = item.createDiv({ cls: "qg-unit-list-side" });
    addStatus(side, unit);
    if (isOverdue(unit)) addBadge(side, "有逾期", "qg-badge-warning");
    side.createDiv({ cls: "qg-muted", text: `最近 ${lastActivity(unit, context.snapshot) || "无记录"}` });
  }
}

function renderRecent(parent: HTMLElement, context: UiContext, dailies: NoteRecord[]): void {
  const section = parent.createEl("section", { cls: "qg-panel" });
  section.createEl("h3", { text: "最近工作记录" });
  if (dailies.length === 0) {
    section.createDiv({ cls: "qg-panel-empty", text: "暂无符合筛选条件的工作记录。" });
    return;
  }
  for (const daily of dailies.slice(0, 8)) {
    const item = section.createEl("button", { cls: "qg-activity-item" });
    item.createSpan({ text: daily.date || "无日期", cls: "qg-activity-date" });
    item.createSpan({ text: daily.name, cls: "qg-activity-title" });
    item.addEventListener("click", () => context.openRecord(daily));
  }
}

function renderUpcoming(parent: HTMLElement, context: UiContext, records: NoteRecord[]): void {
  const section = parent.createEl("section", { cls: "qg-panel" });
  section.createEl("h3", { text: "即将到来的计划与节点" });
  const now = today();
  const items = records
    .flatMap((record) => upcomingDates(record).map((item) => ({ ...item, record })))
    .filter((item) => item.date >= now)
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, 10);
  if (items.length === 0) {
    section.createDiv({ cls: "qg-panel-empty", text: "没有今天或之后的计划、节点。" });
    return;
  }
  for (const item of items) {
    const button = section.createEl("button", { cls: "qg-upcoming-item" });
    button.createSpan({ text: item.date, cls: "qg-activity-date" });
    const text = button.createSpan();
    text.createEl("strong", { text: item.label });
    text.createSpan({ text: ` ${recordTitle(item.record)}` });
    if (item.event) text.createDiv({ cls: "qg-muted", text: item.event });
    button.addEventListener("click", () => context.openRecord(item.record));
  }
}

function renderStatusDistribution(parent: HTMLElement, units: NoteRecord[]): void {
  const section = parent.createEl("section", { cls: "qg-panel" });
  section.createEl("h3", { text: "单体状态分布" });
  if (units.length === 0) {
    section.createDiv({ cls: "qg-panel-empty", text: "暂无数据" });
    return;
  }
  const groups = new Map<string, number>();
  for (const unit of units) {
    const status = unit.status || "未填写状态";
    groups.set(status, (groups.get(status) ?? 0) + 1);
  }
  const bar = section.createDiv({ cls: "qg-status-bar" });
  const legend = section.createDiv({ cls: "qg-status-legend" });
  let index = 0;
  for (const [status, count] of [...groups].sort((a, b) => b[1] - a[1])) {
    const segment = bar.createDiv({ cls: `qg-status-segment qg-tone-${index % 6}` });
    segment.style.width = `${(count / units.length) * 100}%`;
    segment.title = `${status}：${count}`;
    const item = legend.createDiv();
    item.createSpan({ cls: `qg-legend-dot qg-tone-${index % 6}` });
    item.createSpan({ text: `${status} ${count}` });
    index += 1;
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
