import test from "node:test";
import assert from "node:assert/strict";
import { buildSnapshot, NoteRecord, planDatesFrom } from "../src/model";
import { isComplete, rawText, scheduleRange, upcomingDates } from "../src/ui/common";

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
