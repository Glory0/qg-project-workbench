import test from "node:test";
import assert from "node:assert/strict";
import {
  asValues,
  buildSnapshot,
  extractHeadingValue,
  NoteRecord,
  parseDate,
  planDatesFrom,
  rangeOf,
} from "../src/model";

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

test("YAML 单值、数组与链接统一转成字符串数组", () => {
  assert.deepEqual(asValues("单体A"), ["单体A"]);
  assert.deepEqual(asValues(["单体A", "单体B"]), ["单体A", "单体B"]);
  assert.deepEqual(asValues("[[单体A|显示文字]]"), ["单体A"]);
  assert.deepEqual(asValues(null), []);
});

test("日期只使用本地日期字符串并拒绝无效日期", () => {
  assert.equal(parseDate("2025-10-19T23:00:00"), "2025-10-19");
  assert.equal(parseDate("2025-02-30"), "");
  assert.deepEqual(rangeOf(["2025-10-20", "2024-05-28"]), {
    start: "2024-05-28",
    end: "2025-10-20",
  });
});

test("计划字段形成日期范围", () => {
  const dates = planDatesFrom(
    { 开始时间: "2025-10-01", 节点3: "2025-10-20", 计划1: "" },
    ["开始时间", "计划1", "节点3"],
  );
  assert.deepEqual(dates, [
    { field: "开始时间", date: "2025-10-01" },
    { field: "节点3", date: "2025-10-20" },
  ]);
});

test("从指定标题下提取状态并忽略代码块", () => {
  const content = `---\n进行状态: 旧状态\n---\n## 基本信息\n\n\`\`\`base\n状态：错误\n\`\`\`\n- 状态: 🚀进行中\n\n## 其他\n状态：停止`;
  assert.equal(extractHeadingValue(content, "基本信息", "状态："), "🚀进行中");
  assert.equal(extractHeadingValue(content, "其他", "状态："), "停止");
});

test("多单体日记建立多对多关系且项目统计不重复", () => {
  const project = record({
    path: "项目/白玉.md",
    kind: "project",
    projects: ["项目甲"],
    stage: "施工图",
  });
  const otherProject = record({
    path: "项目/其他.md",
    kind: "project",
    projects: ["其他项目"],
    stage: "施工图",
  });
  const unit = record({
    path: "单体/地基.md",
    kind: "unit",
    projects: ["项目甲"],
    units: ["地基处理"],
    stage: "施工图",
  });
  const secondUnit = record({
    path: "单体/项目工作.md",
    kind: "unit",
    projects: ["项目甲"],
    units: ["项目工作"],
    stage: "施工图",
  });
  const sameNameOtherUnit = record({
    path: "单体/其他地基.md",
    kind: "unit",
    projects: ["其他项目"],
    units: ["地基处理"],
    stage: "施工图",
  });
  const daily = record({
    path: "日记/2025-10-19.md",
    kind: "daily",
    projects: ["项目甲"],
    units: ["地基处理", "项目工作"],
    stage: "施工图",
    date: "2025-10-19",
  });

  const snapshot = buildSnapshot([project, otherProject, unit, secondUnit, sameNameOtherUnit, daily]);
  const relation = snapshot.dailyRelations.get(daily.path)!;
  assert.deepEqual([...relation.unitPaths].sort(), [secondUnit.path, unit.path].sort());
  assert.deepEqual([...relation.projectPaths], [project.path]);
  assert.equal(snapshot.projectDailies.get(project.path)!.size, 1);
  assert.equal(snapshot.projectDailies.get(otherProject.path)!.size, 0);
  assert.equal(snapshot.unitDailies.get(unit.path)!.has(daily.path), true);
  assert.equal(snapshot.unitDailies.get(secondUnit.path)!.has(daily.path), true);
});

test("只关联项目的日记不会伪造单体关系", () => {
  const project = record({ path: "项目/P.md", kind: "project", projects: ["P"] });
  const unit = record({
    path: "单体/U.md",
    kind: "unit",
    projects: ["P"],
    units: ["U"],
  });
  const daily = record({ path: "日记/D.md", kind: "daily", projects: ["P"], date: "2025-01-01" });
  const snapshot = buildSnapshot([project, unit, daily]);
  assert.equal(snapshot.dailyRelations.get(daily.path)!.unitPaths.size, 0);
  assert.equal(snapshot.projectDailies.get(project.path)!.size, 1);
  assert.equal(snapshot.unitDailies.get(unit.path)!.size, 0);
});
