import {
  asValues,
  dayNumber,
  displayName,
  NoteRecord,
  parseDate,
  Snapshot,
} from "../model";
import { isComplete, rawText, today } from "./common";
import { UiContext } from "./types";

export type HealthSeverity = "error" | "warning" | "info";
export type HealthIssueType =
  | "invalid-date"
  | "inverted-range"
  | "missing-relation"
  | "ambiguous-name"
  | "missing-event"
  | "empty-project"
  | "inactive-unit";

export interface HealthIssue {
  id: string;
  type: HealthIssueType;
  severity: HealthSeverity;
  path: string;
  recordName: string;
  field: string;
  message: string;
}

export const HEALTH_TYPE_LABELS: Record<HealthIssueType, string> = {
  "invalid-date": "无效日期",
  "inverted-range": "日期区间倒置",
  "missing-relation": "关系缺失或未匹配",
  "ambiguous-name": "同名对象歧义",
  "missing-event": "计划或节点缺少说明",
  "empty-project": "项目没有单体",
  "inactive-unit": "单体缺少近期活动",
};

const SEVERITY_LABELS: Record<HealthSeverity, string> = {
  error: "需处理",
  warning: "需确认",
  info: "提示",
};

const SEVERITY_ORDER: Record<HealthSeverity, number> = { error: 0, warning: 1, info: 2 };
const STALE_DAYS = 90;

export function auditSnapshot(
  snapshot: Snapshot,
  planDateFields: string[],
  baseDate: string,
): HealthIssue[] {
  const issues: HealthIssue[] = [];
  const add = (
    record: NoteRecord,
    type: HealthIssueType,
    severity: HealthSeverity,
    message: string,
    field = "",
  ) => {
    issues.push({
      id: `${record.path}:${type}:${field}:${message}`,
      type,
      severity,
      path: record.path,
      recordName: displayName(record),
      field,
      message,
    });
  };

  const all = [...snapshot.projects, ...snapshot.units, ...snapshot.dailies];
  const entityDateFields = [...new Set(["开始时间", "结束时间", ...planDateFields])];
  for (const record of all) {
    const dateFields = record.kind === "daily" ? ["日期", "DL", "DC"] : entityDateFields;
    for (const field of dateFields) auditDateField(record, field, add);

    if (record.kind !== "daily") {
      const start = parseDate(record.fields["开始时间"]);
      const end = parseDate(record.fields["结束时间"]);
      if (start && end && start > end) {
        add(record, "inverted-range", "error", `开始时间 ${start} 晚于结束时间 ${end}。`, "开始时间/结束时间");
      }
      auditEventDescriptions(record, add);
    }
  }

  for (const project of snapshot.projects) {
    if ((snapshot.projectUnits.get(project.path)?.size ?? 0) === 0) {
      add(project, "empty-project", "info", "项目下没有关联单体，请确认是否缺少单体笔记或项目名称、阶段未匹配。");
    }
  }

  const unitProjectCounts = new Map<string, number>();
  for (const unitPaths of snapshot.projectUnits.values()) {
    for (const path of unitPaths) unitProjectCounts.set(path, (unitProjectCounts.get(path) ?? 0) + 1);
  }
  const baseDay = dayNumber(baseDate);
  for (const unit of snapshot.units) {
    if (unit.projects.length === 0) {
      add(unit, "missing-relation", "warning", "单体未填写项目名称。", "项目名称");
    } else if ((unitProjectCounts.get(unit.path) ?? 0) === 0) {
      add(unit, "missing-relation", "warning", "未匹配到项目笔记，请检查项目名称和阶段。", "项目名称/阶段");
    }
    if (isComplete(unit)) continue;
    const activityDates = [...(snapshot.unitDailies.get(unit.path) ?? [])]
      .map((path) => snapshot.records.get(path)?.date ?? "")
      .filter(Boolean)
      .sort();
    if (activityDates.length === 0) {
      add(unit, "inactive-unit", "info", "进行中的单体尚无工作记录。");
      continue;
    }
    const latest = activityDates[activityDates.length - 1];
    const elapsed = baseDay - dayNumber(latest);
    if (elapsed > STALE_DAYS) {
      add(unit, "inactive-unit", "info", `进行中的单体已 ${elapsed} 天没有工作记录，最近记录为 ${latest}。`);
    }
  }

  for (const daily of snapshot.dailies) {
    const relation = snapshot.dailyRelations.get(daily.path);
    if (daily.projects.length === 0 && daily.units.length === 0) {
      add(daily, "missing-relation", "warning", "每日工作未填写项目名称和单体。", "项目名称/单体");
      continue;
    }
    if (daily.units.length > 0 && (relation?.unitPaths.size ?? 0) === 0) {
      add(daily, "missing-relation", "warning", "填写的单体未匹配到单体笔记，请检查单体名称、项目名称和阶段。", "单体");
    }
    if ((relation?.projectPaths.size ?? 0) === 0 && (relation?.unitPaths.size ?? 0) === 0) {
      add(daily, "missing-relation", "warning", "每日工作未形成任何有效项目或单体关系。", "项目名称/单体/阶段");
    }
  }

  auditAmbiguousNames(snapshot.projects, "项目", add);
  auditAmbiguousNames(snapshot.units, "单体", add);

  return issues.sort((a, b) =>
    SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] ||
    a.recordName.localeCompare(b.recordName, "zh-CN", { numeric: true }) ||
    a.type.localeCompare(b.type),
  );
}

type IssueAdder = (
  record: NoteRecord,
  type: HealthIssueType,
  severity: HealthSeverity,
  message: string,
  field?: string,
) => void;

function auditDateField(record: NoteRecord, field: string, add: IssueAdder): void {
  const raw = record.fields[field];
  if (raw === null || raw === undefined) return;
  const values = asValues(raw);
  if (values.length === 0) return;
  const invalid = values.filter((value) => !parseDate(value));
  if (invalid.length > 0) {
    add(record, "invalid-date", "error", `日期值无法识别：${invalid.join("、")}。请使用 YYYY-MM-DD。`, field);
  }
}

function auditEventDescriptions(record: NoteRecord, add: IssueAdder): void {
  for (const field of Object.keys(record.fields)) {
    if (!/^(计划|节点)[123]$/.test(field)) continue;
    if (!asValues(record.fields[field]).some((value) => Boolean(parseDate(value)))) continue;
    if (!rawText(record, `${field}事件`)) {
      add(record, "missing-event", "info", `${field} 已填写日期，但 ${field}事件 为空。`, `${field}事件`);
    }
  }
}

function auditAmbiguousNames(records: NoteRecord[], label: string, add: IssueAdder): void {
  const groups = new Map<string, NoteRecord[]>();
  for (const record of records) {
    const name = displayName(record);
    const current = groups.get(name) ?? [];
    current.push(record);
    groups.set(name, current);
  }
  for (const [name, group] of groups) {
    if (group.length < 2 || !group.some((record) => !record.stage)) continue;
    for (const record of group) {
      add(
        record,
        "ambiguous-name",
        "warning",
        `共有 ${group.length} 篇同名${label}“${name}”，且存在空阶段，可能产生歧义关联。`,
        "阶段",
      );
    }
  }
}

export function renderHealth(context: UiContext): void {
  const { container, state } = context;
  const planDateFields = context.settings.planDateFields
    .split(/[,，\n]/)
    .map((item) => item.trim())
    .filter(Boolean);
  const issues = auditSnapshot(context.snapshot, planDateFields, today());
  const counts = countSeverities(issues);
  const totalRecords = context.snapshot.projects.length + context.snapshot.units.length + context.snapshot.dailies.length;
  container.createDiv({
    cls: "qg-view-intro",
    text: `检查全部 ${totalRecords} 篇已索引笔记，不受顶部搜索和筛选影响。仅报告问题，点击条目打开原笔记，不会自动修改。`,
  });

  const metrics = container.createDiv({ cls: "qg-metric-grid qg-health-metrics" });
  addHealthMetric(metrics, "发现问题", issues.length, "全部严重级别");
  addHealthMetric(metrics, "需处理", counts.error, "无效日期、区间倒置", counts.error > 0);
  addHealthMetric(metrics, "需确认", counts.warning, "关系或同名歧义", counts.warning > 0);
  addHealthMetric(metrics, "提示", counts.info, "说明、单体与活动检查");

  const toolbar = container.createDiv({ cls: "qg-view-toolbar qg-health-toolbar" });
  const severity = toolbar.createEl("select", { cls: "qg-compact-select" });
  severity.createEl("option", { text: "全部级别", value: "all" });
  for (const value of ["error", "warning", "info"] as HealthSeverity[]) {
    severity.createEl("option", { text: SEVERITY_LABELS[value], value });
  }
  if (!["all", "error", "warning", "info"].includes(state.healthSeverity)) state.healthSeverity = "all";
  severity.value = state.healthSeverity;
  severity.addEventListener("change", () => {
    state.healthSeverity = severity.value;
    context.rerender();
  });

  const availableTypes = new Set(issues.map((issue) => issue.type));
  const type = toolbar.createEl("select", { cls: "qg-compact-select qg-health-type-select" });
  type.createEl("option", { text: "全部问题类型", value: "all" });
  for (const value of Object.keys(HEALTH_TYPE_LABELS) as HealthIssueType[]) {
    if (availableTypes.has(value)) type.createEl("option", { text: HEALTH_TYPE_LABELS[value], value });
  }
  if (state.healthType !== "all" && !availableTypes.has(state.healthType as HealthIssueType)) {
    state.healthType = "all";
  }
  type.value = state.healthType;
  type.addEventListener("change", () => {
    state.healthType = type.value;
    context.rerender();
  });

  const filtered = issues.filter((issue) =>
    (state.healthSeverity === "all" || issue.severity === state.healthSeverity) &&
    (state.healthType === "all" || issue.type === state.healthType),
  );
  toolbar.createSpan({ text: `${filtered.length} 项`, cls: "qg-toolbar-note" });
  if (filtered.length === 0) {
    container.createDiv({
      cls: "qg-empty",
      text: issues.length === 0 ? "未发现当前检查规则覆盖的问题。" : "当前级别和类型下没有问题。",
    });
    return;
  }

  let budget = context.settings.maxRows;
  let rendered = 0;
  for (const issueType of Object.keys(HEALTH_TYPE_LABELS) as HealthIssueType[]) {
    const group = filtered.filter((issue) => issue.type === issueType);
    if (group.length === 0 || budget <= 0) continue;
    const panel = container.createDiv({ cls: "qg-panel qg-health-panel" });
    const heading = panel.createDiv({ cls: "qg-panel-heading" });
    heading.createEl("h3", { text: HEALTH_TYPE_LABELS[issueType] });
    heading.createSpan({ text: String(group.length), cls: "qg-count-badge" });
    for (const issue of group.slice(0, budget)) {
      const item = panel.createEl("button", { cls: `qg-health-issue qg-health-${issue.severity}` });
      item.title = `${issue.recordName}\n${issue.path}\n点击打开原笔记`;
      item.addEventListener("click", () => context.openPath(issue.path));
      const top = item.createDiv({ cls: "qg-health-issue-top" });
      top.createSpan({ text: SEVERITY_LABELS[issue.severity], cls: "qg-health-severity" });
      top.createSpan({ text: issue.recordName, cls: "qg-health-record-name" });
      if (issue.field) top.createSpan({ text: issue.field, cls: "qg-badge" });
      item.createDiv({ cls: "qg-health-message", text: issue.message });
      const footer = item.createDiv({ cls: "qg-health-issue-footer" });
      footer.createSpan({ text: issue.path, cls: "qg-health-path" });
      footer.createSpan({ text: "打开原笔记 →", cls: "qg-health-open" });
      budget -= 1;
      rendered += 1;
    }
  }
  if (rendered < filtered.length) {
    container.createDiv({
      cls: "qg-limit-note",
      text: `为保持流畅，仅显示前 ${rendered} 项，共 ${filtered.length} 项。可按级别或类型缩小范围。`,
    });
  }
}

function countSeverities(issues: HealthIssue[]): Record<HealthSeverity, number> {
  return {
    error: issues.filter((issue) => issue.severity === "error").length,
    warning: issues.filter((issue) => issue.severity === "warning").length,
    info: issues.filter((issue) => issue.severity === "info").length,
  };
}

function addHealthMetric(
  parent: HTMLElement,
  label: string,
  value: number,
  note: string,
  warning = false,
): void {
  const metric = parent.createDiv({ cls: `qg-metric ${warning ? "qg-metric-warning" : ""}` });
  metric.createDiv({ cls: "qg-metric-label", text: label });
  metric.createDiv({ cls: "qg-metric-value", text: String(value) });
  metric.createDiv({ cls: "qg-metric-note", text: note });
}
