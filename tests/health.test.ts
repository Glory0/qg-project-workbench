import test from "node:test";
import assert from "node:assert/strict";
import { buildSnapshot, NoteRecord, planDatesFrom } from "../src/model";
import { auditSnapshot } from "../src/ui/health";

const PLAN_FIELDS = ["开始时间", "结束时间", "计划1", "计划2", "计划3", "节点1", "节点2", "节点3"];

function record(partial: Partial<NoteRecord> & Pick<NoteRecord, "path" | "kind">): NoteRecord {
  return {
    path: partial.path,
    name: partial.name ?? partial.path.split("/").pop()!.replace(/\.md$/, ""),
    kind: partial.kind,
    fields: partial.fields ?? {},
    projects: partial.projects ?? [],
    units: partial.units ?? [],
    stage: partial.stage ?? "",
    status: partial.status ?? "",
    noteType: partial.noteType ?? "",
    completion: partial.completion ?? "",
    date: partial.date ?? "",
    deadline: partial.deadline ?? "",
    dc: partial.dc ?? "",
    planDates: partial.planDates ?? [],
  };
}

test("数据体检发现无效日期、倒置区间和缺少事件说明", () => {
  const project = record({
    path: "P.md",
    kind: "project",
    projects: ["项目甲"],
    fields: { 开始时间: "2026-03-10", 结束时间: "2026-03-01", 计划1: "2026-03-15" },
    planDates: planDatesFrom({ 开始时间: "2026-03-10", 结束时间: "2026-03-01", 计划1: "2026-03-15" }, PLAN_FIELDS),
  });
  const unit = record({
    path: "U.md",
    kind: "unit",
    projects: ["项目甲"],
    units: ["单体甲"],
    fields: { DL: "2026-02-30" },
  });
  const daily = record({
    path: "D.md",
    kind: "daily",
    projects: ["项目甲"],
    fields: { 日期: "2026-02-30", DL: "明天" },
  });
  const issues = auditSnapshot(buildSnapshot([project, unit, daily]), PLAN_FIELDS, "2026-03-20");
  assert.ok(issues.some((issue) => issue.type === "inverted-range" && issue.path === "P.md"));
  assert.ok(issues.some((issue) => issue.type === "missing-event" && issue.field === "计划1事件"));
  assert.equal(issues.filter((issue) => issue.type === "invalid-date" && issue.path === "D.md").length, 2);
});

test("数据体检区分有效项目直联日记与完全缺失关系", () => {
  const project = record({ path: "P.md", kind: "project", projects: ["项目甲"] });
  const unit = record({ path: "U.md", kind: "unit", projects: ["项目甲"], units: ["单体甲"] });
  const direct = record({ path: "D-direct.md", kind: "daily", projects: ["项目甲"], date: "2026-03-01" });
  const missing = record({ path: "D-missing.md", kind: "daily", date: "2026-03-01" });
  const unmatched = record({ path: "D-unmatched.md", kind: "daily", units: ["不存在"], date: "2026-03-01" });
  const issues = auditSnapshot(buildSnapshot([project, unit, direct, missing, unmatched]), PLAN_FIELDS, "2026-03-20");
  assert.equal(issues.some((issue) => issue.path === direct.path && issue.type === "missing-relation"), false);
  assert.ok(issues.some((issue) => issue.path === missing.path && issue.type === "missing-relation"));
  assert.ok(issues.some((issue) => issue.path === unmatched.path && issue.type === "missing-relation"));
});

test("数据体检报告同名空阶段歧义和进行中单体长期无活动", () => {
  const first = record({ path: "P1.md", kind: "project", projects: ["同名项目"], stage: "" });
  const second = record({ path: "P2.md", kind: "project", projects: ["同名项目"], stage: "施工图" });
  const unit = record({ path: "U.md", kind: "unit", projects: ["同名项目"], units: ["单体甲"], stage: "施工图" });
  const daily = record({
    path: "D.md",
    kind: "daily",
    projects: ["同名项目"],
    units: ["单体甲"],
    stage: "施工图",
    date: "2026-01-01",
  });
  const issues = auditSnapshot(buildSnapshot([first, second, unit, daily]), PLAN_FIELDS, "2026-04-02");
  assert.equal(issues.filter((issue) => issue.type === "ambiguous-name").length, 2);
  const inactive = issues.find((issue) => issue.type === "inactive-unit" && issue.path === unit.path);
  assert.ok(inactive);
  assert.match(inactive.message, /91 天/);
});
