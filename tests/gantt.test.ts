import test from "node:test";
import assert from "node:assert/strict";
import { dayNumber, NoteRecord } from "../src/model";
import {
  captureGanttViewport,
  clampGanttScrollOffset,
  fitGanttTicks,
  ganttTicks,
  getVisibleActivityOverflow,
  ganttRowHeight,
  isoWeekNumber,
  measureActivityPositions,
  restoreGanttScrollLeft,
  sortedActivities,
} from "../src/ui/gantt";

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

test("逐点影子保留每个屏幕外日记的纵横位置", () => {
  const positions = [
    { x: 250, y: 100, title: "右一" },
    { x: 10, y: 120, title: "左一" },
    { x: 150, y: 140, title: "视口内" },
    { x: 50, y: 20, title: "垂直视口外" },
    { x: 300, y: 160, title: "右二" },
  ];
  const overflow = getVisibleActivityOverflow(positions, 60, 200, 80, 180);
  assert.deepEqual(overflow.map((item) => `${item.side}:${item.title}`), ["right:右一", "left:左一", "right:右二"]);
  assert.equal(overflow[0].y, 100);
  assert.equal(overflow[1].y, 120);
  assert.deepEqual(getVisibleActivityOverflow(positions, 0, 400, 0, 300), []);
});

test("甘特缩放以原时间轴中心定位并保留纵向位置", () => {
  const viewport = captureGanttViewport(200, 238, 600, dayNumber("2026-01-01"), 20);
  assert.equal(viewport.anchorDay, dayNumber("2026-01-01") + 25);
  assert.equal(viewport.anchorRatio, 0.5);
  assert.equal(viewport.scrollTop, 238);
  assert.equal(restoreGanttScrollLeft(viewport, dayNumber("2025-12-01"), 10, 600), 260);
});

test("日刻度标记周末且周月刻度按周期交替明暗", () => {
  const days = ganttTicks(dayNumber("2026-12-11"), dayNumber("2026-12-13"), "day");
  assert.deepEqual(days.map((tick) => tick.tone), ["", "weekend", "weekend"]);

  const weeks = ganttTicks(dayNumber("2026-12-07"), dayNumber("2026-12-21"), "week");
  assert.equal(weeks[0].label, "2026/12/07\n第50周");
  assert.equal(weeks.length, 3);
  assert.notEqual(weeks[0].tone, weeks[1].tone);
  assert.notEqual(weeks[1].tone, weeks[2].tone);

  const crossMonth = ganttTicks(dayNumber("2026-11-30"), dayNumber("2026-12-14"), "week");
  assert.equal(crossMonth[0].monthStart, true);
  assert.equal(crossMonth[1].monthStart, false);
  assert.notEqual(crossMonth[0].monthAlternate, crossMonth[1].monthAlternate);

  const months = ganttTicks(dayNumber("2026-01-01"), dayNumber("2026-04-01"), "month");
  assert.equal(months.length, 4);
  assert.notEqual(months[0].tone, months[1].tone);
  assert.notEqual(months[1].tone, months[2].tone);
});

test("ISO 周数正确处理跨年第 1 周", () => {
  assert.equal(isoWeekNumber("2026-01-01"), 1);
  assert.equal(isoWeekNumber("2025-12-29"), 1);
  assert.equal(isoWeekNumber("2026-12-07"), 50);
});

test("适应宽度自动切换刻度并避免长区间文字重叠", () => {
  const shortRange = fitGanttTicks(dayNumber("2026-01-01"), dayNumber("2026-03-31"), 700);
  assert.equal(shortRange.zoom, "month");

  const start = dayNumber("2010-01-01");
  const end = dayNumber("2030-12-31");
  const width = 800;
  const layout = fitGanttTicks(start, end, width);
  const pixelsPerDay = width / (end - start + 1);
  const minimumSpacing = layout.zoom === "year" ? 52 : 0;
  assert.equal(layout.zoom, "year");
  assert.equal(layout.ticks.length < 21, true);
  for (let index = 1; index < layout.ticks.length; index += 1) {
    const spacing = (layout.ticks[index].day - layout.ticks[index - 1].day) * pixelsPerDay;
    assert.equal(spacing >= minimumSpacing, true);
  }
});

test("紧凑模式实际降低折叠行与日记行高度", () => {
  assert.equal(ganttRowHeight(0, false, true), 52);
  assert.equal(ganttRowHeight(1, true, true), 68);
  assert.equal(ganttRowHeight(0, false, false), 82);
  assert.equal(ganttRowHeight(1, true, true) < ganttRowHeight(1, true, false), true);
});

test("Gantt 展开重渲染后恢复原滚动位置并限制在有效范围", () => {
  assert.equal(clampGanttScrollOffset(238, 1000, 300), 238);
  assert.equal(clampGanttScrollOffset(900, 1000, 300), 700);
  assert.equal(clampGanttScrollOffset(-20, 1000, 300), 0);
  assert.equal(clampGanttScrollOffset(120, 200, 300), 0);
});

test("Gantt 影子读取实际圆点中心而不是依赖估算行高", () => {
  const elementAt = (top: number, height = 8) => ({
    getBoundingClientRect: () => ({ top, height }),
  }) as unknown as HTMLElement;
  const canvas = elementAt(100, 2000);
  const positions = measureActivityPositions(canvas, [
    { x: 250, title: "普通行", dot: elementAt(211) },
    { x: 300, title: "折叠或紧凑调整后的行", dot: elementAt(357) },
  ]);
  assert.deepEqual(positions, [
    { x: 250, y: 115, title: "普通行" },
    { x: 300, y: 261, title: "折叠或紧凑调整后的行" },
  ]);
});
