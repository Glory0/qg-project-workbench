import test from "node:test";
import assert from "node:assert/strict";
import { NoteRecord } from "../src/model";
import { ganttRowHeight, sortedActivities } from "../src/ui/gantt";

function daily(path: string, date: string, name: string): NoteRecord {
  return {
    path,
    name,
    kind: "daily",
    fields: {},
    projects: [],
    units: [],
    stage: "",
    status: "",
    noteType: "",
    completion: "",
    date,
    deadline: "",
    dc: "",
    planDates: [],
  };
}

test("同日实际日记保留为独立纵向行并按时间排序", () => {
  const records = sortedActivities([
    daily("D3.md", "2025-10-21", "第三天"),
    daily("D2.md", "2025-10-20", "同日第二篇"),
    daily("D1.md", "2025-10-20", "同日第一篇"),
    daily("D0.md", "", "无日期"),
  ]);
  assert.equal(records[0].date, "2025-10-20");
  assert.equal(records[2].path, "D3.md");
  assert.deepEqual(new Set(records.slice(0, 2).map((record) => record.path)), new Set(["D1.md", "D2.md"]));
  assert.equal(records.filter((record) => record.date === "2025-10-20").length, 2);
});

test("Gantt 行高随纵向日记数量增加并支持紧凑模式", () => {
  const collapsed = ganttRowHeight(0, false, false);
  const twoRows = ganttRowHeight(2, true, false);
  const threeRows = ganttRowHeight(3, true, false);
  assert.equal(threeRows > twoRows, true);
  assert.equal(twoRows > collapsed, true);
  assert.equal(ganttRowHeight(3, true, true) < threeRows, true);
});
