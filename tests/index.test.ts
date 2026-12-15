import test from "node:test";
import assert from "node:assert/strict";
import { TFile } from "obsidian";
import { QgIndex } from "../src/index";
import { DEFAULT_SETTINGS } from "../src/settings";

interface MockFile extends TFile {
  frontmatter: Record<string, unknown>;
}

function file(path: string, frontmatter: Record<string, unknown>): MockFile {
  return Object.assign(new TFile(path), { frontmatter });
}

function appFor(files: MockFile[]) {
  return {
    vault: {
      getMarkdownFiles: () => files,
      getAbstractFileByPath: (path: string) => files.find((item) => item.path === path),
      cachedRead: async () => "",
    },
    metadataCache: {
      getFileCache: (target: MockFile) => ({ frontmatter: target.frontmatter }),
    },
  };
}

test("完整重建索引期间保留旧快照，完成后一次性替换", async () => {
  const project = file("项目/P.md", { 笔记属性: "项目大纲", 项目名称: "项目甲", 进行状态: "进行中" });
  const files = [project];
  const index = new QgIndex(appFor(files) as never, () => ({ ...DEFAULT_SETTINGS, includedFolders: "" }));
  const emitted: number[] = [];
  index.onChange((snapshot) => emitted.push(snapshot.projects.length));
  try {
    await index.build();
    const firstSnapshot = index.getSnapshot();
    project.frontmatter = { ...project.frontmatter, 项目名称: "项目乙" };
    await index.build();
    assert.deepEqual(emitted, [0, 1, 1, 1]);
    assert.equal(emitted.slice(1).every((count) => count === 1), true);
    assert.notEqual(index.getSnapshot(), firstSnapshot);
    assert.equal(firstSnapshot.projects[0].projects[0], "项目甲");
    assert.equal(index.getSnapshot().projects[0].projects[0], "项目乙");
    assert.equal(index.building, false);
  } finally {
    index.destroy();
  }
});

test("增量更新只重建一次关系快照并保留其他记录", async () => {
  const project = file("项目/P.md", { 笔记属性: "项目大纲", 项目名称: "项目甲" });
  const unit = file("单体/U.md", { 笔记属性: "项目单体", 项目名称: "项目甲", 单体: "单体甲" });
  const files = [project, unit];
  const index = new QgIndex(appFor(files) as never, () => ({ ...DEFAULT_SETTINGS, includedFolders: "" }));
  try {
    await index.build();
    let emissions = 0;
    index.onChange(() => { emissions += 1; });
    unit.frontmatter = { ...unit.frontmatter, 单体: "单体乙" };
    index.queue(unit);
    await new Promise((resolve) => setTimeout(resolve, 350));
    assert.equal(emissions, 1);
    assert.equal(index.getSnapshot().projects.length, 1);
    assert.equal(index.getSnapshot().units[0].units[0], "单体乙");
    assert.equal(index.getSnapshot().projectUnits.get(project.path)?.has(unit.path), true);
  } finally {
    index.destroy();
  }
});
