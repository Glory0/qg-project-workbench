import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_SETTINGS, isIncludedPath } from "../src/settings";

test("索引目录支持排除测试库及其子目录", () => {
  const settings = {
    ...DEFAULT_SETTINGS,
    includedFolders: "992-QG项目,990-日记",
    excludedFolders: "990-日记/测试",
  };
  assert.equal(isIncludedPath("990-日记/2026-12-13.md", settings), true);
  assert.equal(isIncludedPath("992-QG项目/gantt/单体.md", settings), true);
  assert.equal(isIncludedPath("990-日记/测试/2025-10-19.md", settings), false);
  assert.equal(isIncludedPath("990-日记/测试/子目录/笔记.md", settings), false);
  assert.equal(isIncludedPath("其他目录/笔记.md", settings), false);
});
