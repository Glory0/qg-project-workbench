import test from "node:test";
import assert from "node:assert/strict";
import { buildSnapshot, NoteRecord, planDatesFrom } from "../src/model";
import { boardGroupValues } from "../src/ui/board";
import {
  compareProjectNumbers,
  dailyPersonNames,
  entityPersonNames,
  isComplete,
  matchesPersonFilters,
  matchesStatusFilters,
  matchesTypeFilters,
  personNames,
  presetDateRange,
  rawText,
  recordSearchText,
  relatedProjects,
  scheduleRange,
  upcomingDates,
} from "../src/ui/common";
import { filterSelectOptions, toggleSelectedValue } from "../src/ui/searchable-select";

test("每日工作按全部对接人分别归组", () => {
  const daily = record({
    path: "D-people.md",
    kind: "daily",
    fields: { 对接人: ["余杰", "郝丽华"] },
  });
  assert.deepEqual(boardGroupValues(daily, "daily", "person", []), ["余杰", "郝丽华"]);
  assert.deepEqual(boardGroupValues(record({ path: "D-none.md", kind: "daily" }), "daily", "person", []), ["未填写对接人"]);
});

test("项目编号采用自然排序且空编号置后", () => {
  const second = record({ path: "P2.md", kind: "project", fields: { 项目编号: "QG-2" } });
  const tenth = record({ path: "P10.md", kind: "project", name: "项目十", fields: { 项目编号: "QG-10" } });
  const empty = record({ path: "P0.md", kind: "project", name: "无编号" });
  assert.equal(compareProjectNumbers(second, tenth) < 0, true);
  assert.equal(compareProjectNumbers(tenth, empty) < 0, true);
  assert.deepEqual([empty, tenth, second].sort(compareProjectNumbers).map((item) => item.path), ["P2.md", "P10.md", "P0.md"]);
});

function record(partial: Partial<NoteRecord> & Pick<NoteRecord, "path" | "kind">): NoteRecord {
  return {
    path: partial.path,
    name: partial.name ?? "测试",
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

test("完整 Frontmatter 字段在索引快照中保留", () => {
  const fields = { 笔记属性: "项目单体", 自定义字段: ["甲", "乙"], 负责人: "张三" };
  const snapshot = buildSnapshot([record({ path: "单体.md", kind: "unit", fields })]);
  assert.deepEqual(snapshot.units[0].fields, fields);
  assert.equal(rawText(snapshot.units[0], "自定义字段"), "甲、乙");
});

test("完成判断不会把未完成误判为完成", () => {
  assert.equal(isComplete(record({ path: "D1.md", kind: "daily", completion: "未完成" })), false);
  assert.equal(isComplete(record({ path: "D2.md", kind: "daily", completion: "✅已完成" })), true);
  assert.equal(isComplete(record({ path: "U.md", kind: "unit", status: "🚀进行中" })), false);
});

test("开始结束范围与计划节点保持独立并读取事件", () => {
  const fields = {
    开始时间: "2025-01-01",
    结束时间: "2025-01-03",
    计划1: "2025-01-10",
    计划1事件: "提交图纸",
    节点3: "2025-01-20",
    节点3事件: "验收",
  };
  const unit = record({
    path: "U.md",
    kind: "unit",
    fields,
    planDates: planDatesFrom(fields, ["开始时间", "结束时间", "计划1", "节点3"]),
  });
  assert.deepEqual(scheduleRange(unit), { start: "2025-01-01", end: "2025-01-03" });
  assert.deepEqual(upcomingDates(unit), [
    { date: "2025-01-10", label: "计划1", event: "提交图纸" },
    { date: "2025-01-20", label: "节点3", event: "验收" },
  ]);
});

test("项目下拉按输入关键词筛选候选项", () => {
  const options = [
    { value: "P1", label: "项目甲 · 施工图" },
    { value: "P2", label: "项目乙 · 方案" },
    { value: "P3", label: "项目丙 · 施工图" },
  ];
  assert.deepEqual(filterSelectOptions(options, "施工图").map((option) => option.value), ["P1", "P3"]);
  assert.deepEqual(filterSelectOptions(options, "项目乙").map((option) => option.value), ["P2"]);
  assert.deepEqual(filterSelectOptions(options, "不存在"), []);
  assert.deepEqual(filterSelectOptions(options, "  "), options);
});

test("子项总览可反查全部关联项目", () => {
  const first = record({ path: "P1.md", kind: "project", projects: ["项目甲"] });
  const second = record({ path: "P2.md", kind: "project", projects: ["项目乙"] });
  const unit = record({ path: "U.md", kind: "unit", projects: ["项目甲"], units: ["地基处理"] });
  const snapshot = buildSnapshot([first, second, unit]);
  assert.deepEqual(relatedProjects(unit, snapshot).map((project) => project.path), ["P1.md"]);
});

test("多选值按选择顺序添加并可再次点击取消", () => {
  const first = toggleSelectedValue([], "P1");
  const second = toggleSelectedValue(first, "P2");
  assert.deepEqual(first, ["P1"]);
  assert.deepEqual(second, ["P1", "P2"]);
  assert.deepEqual(toggleSelectedValue(second, "P1"), ["P2"]);
});

test("项目子项状态与日记状态分别过滤互不干扰", () => {
  const unit = record({ path: "U.md", kind: "unit", status: "进行中" });
  const daily = record({ path: "D.md", kind: "daily", completion: "已完成" });
  assert.equal(matchesStatusFilters(unit, ["进行中"], []), true);
  assert.equal(matchesStatusFilters(unit, ["已完成"], []), false);
  assert.equal(matchesStatusFilters(unit, [], ["未完成"]), true);
  assert.equal(matchesStatusFilters(daily, ["进行中"], []), true);
  assert.equal(matchesStatusFilters(daily, [], ["已完成"]), true);
  assert.equal(matchesStatusFilters(daily, [], ["未完成"]), false);
});

test("近月日期筛选包含今天并正确处理月末", () => {
  assert.deepEqual(presetDateRange("2months", "2026-03-31"), {
    start: "2026-02-28",
    end: "2026-03-31",
  });
  assert.deepEqual(presetDateRange("3months", "2026-03-31"), {
    start: "2026-01-31",
    end: "2026-03-31",
  });
  assert.deepEqual(presetDateRange("6months", "2026-03-31"), {
    start: "2025-10-31",
    end: "2026-03-31",
  });
  assert.deepEqual(presetDateRange("month", "2026-02-13"), {
    start: "2026-02-01",
    end: "2026-02-28",
  });
  assert.deepEqual(presetDateRange("week", "2026-12-13"), {
    start: "2026-12-07",
    end: "2026-12-13",
  });
});


test("类型筛选只过滤日记且不影响项目子项", () => {
  const work = record({ path: "D1.md", kind: "daily", noteType: "工作记录" });
  const meeting = record({ path: "D2.md", kind: "daily", noteType: "会议记录" });
  const project = record({ path: "P.md", kind: "project", noteType: "项目" });
  const unit = record({ path: "U.md", kind: "unit", noteType: "单体" });
  assert.equal(matchesTypeFilters(work, ["工作记录"]), true);
  assert.equal(matchesTypeFilters(meeting, ["工作记录"]), false);
  assert.equal(matchesTypeFilters(work, []), true);
  assert.equal(matchesTypeFilters(project, ["工作记录"]), true);
  assert.equal(matchesTypeFilters(unit, ["工作记录"]), true);
});


test("每日工作看板按选中的一个或多个单体归组", () => {
  const daily = record({
    path: "D.md",
    kind: "daily",
    units: ["单体甲", "单体乙", "单体丙"],
    noteType: "工作记录",
  });
  assert.deepEqual(boardGroupValues(daily, "daily", "unit", []), ["单体甲", "单体乙", "单体丙"]);
  assert.deepEqual(boardGroupValues(daily, "daily", "unit", ["单体乙"]), ["单体乙"]);
  assert.deepEqual(boardGroupValues(daily, "daily", "unit", ["单体乙", "单体丙"]), ["单体乙", "单体丙"]);
  assert.deepEqual(boardGroupValues(daily, "daily", "type", ["单体乙"]), ["工作记录"]);
});

test("看板按全部实际关联项目分组并遵循项目筛选", () => {
  const daily = record({ path: "D.md", kind: "daily", projects: ["项目甲", "项目乙", "项目丙"] });
  const unit = record({ path: "U.md", kind: "unit", projects: ["项目甲", "项目乙"] });
  assert.deepEqual(boardGroupValues(daily, "daily", "project"), ["项目甲", "项目乙", "项目丙"]);
  assert.deepEqual(boardGroupValues(daily, "daily", "project", [], ["项目乙", "项目丙"]), ["项目乙", "项目丙"]);
  assert.deepEqual(boardGroupValues(unit, "unit", "project"), ["项目甲", "项目乙"]);
  assert.deepEqual(boardGroupValues(record({ path: "D0.md", kind: "daily" }), "daily", "project"), ["未关联项目"]);
});

test("搜索文本缓存内容覆盖名称路径与全部 Frontmatter", () => {
  const daily = record({
    path: "日记/D.md",
    name: "2026-03-01",
    kind: "daily",
    fields: { 对接人: ["张三", "李四"], 自定义字段: "特殊关键词" },
  });
  const text = recordSearchText(daily);
  assert.ok(text.includes("日记/d.md"));
  assert.ok(text.includes("2026-03-01"));
  assert.ok(text.includes("对接人 张三、李四"));
  assert.ok(text.includes("特殊关键词"));
});

test("项目子项人员覆盖负责人、专业和设校审字段并排除非人员标记", () => {
  const unit = record({
    path: "U.md",
    kind: "unit",
    fields: {
      负责人: "赵强",
      建: "刘晓琴",
      水: "彭玉泉、乔巍",
      "结-设": ["【N】", "郝丽华"],
      "结-校": "[[张卓韬]]",
      "结-审": ["余杰"],
      进行状态: "进行中",
    },
  });
  assert.deepEqual(
    entityPersonNames(unit).sort(),
    ["赵强", "刘晓琴", "彭玉泉", "乔巍", "郝丽华", "张卓韬", "余杰"].sort(),
  );
  assert.equal(entityPersonNames(unit).includes("【N】"), false);
  assert.equal(entityPersonNames(unit).includes("进行中"), false);
});

test("日记对接人支持数组、多人分隔和维基链接", () => {
  assert.deepEqual(personNames("[[郝丽华]]、[[张卓韬]]"), ["郝丽华", "张卓韬"]);
  const daily = record({
    path: "D.md",
    kind: "daily",
    fields: { 对接人: ["马鸣 ,徐艳宏", "[[陈宇]]"] },
  });
  assert.deepEqual(dailyPersonNames(daily), ["马鸣", "徐艳宏", "陈宇"]);
  assert.deepEqual(dailyPersonNames(record({ path: "U.md", kind: "unit" })), []);
});

test("项目人员与日记对接人两类筛选独立且支持多选", () => {
  const unit = record({ path: "U.md", kind: "unit", fields: { "结-设": ["郝丽华", "岳慧涛"] } });
  const daily = record({ path: "D.md", kind: "daily", fields: { 对接人: ["马鸣", "徐艳宏"] } });
  assert.equal(matchesPersonFilters(unit, ["郝丽华"], []), true);
  assert.equal(matchesPersonFilters(unit, ["张卓韬"], []), false);
  assert.equal(matchesPersonFilters(unit, ["郝丽华"], ["马鸣"]), true);
  assert.equal(matchesPersonFilters(daily, [], ["徐艳宏"]), true);
  assert.equal(matchesPersonFilters(daily, [], ["陈宇"]), false);
  assert.equal(matchesPersonFilters(daily, ["郝丽华"], ["徐艳宏"]), true);
  assert.equal(matchesPersonFilters(daily, [], ["陈宇", "马鸣"]), true);
});
