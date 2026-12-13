import { App } from "obsidian";

export type StatusSource = "property" | "heading";

export interface QgSettings {
  includedFolders: string;
  excludedFolders: string;
  statusSource: StatusSource;
  statusProperty: string;
  statusHeading: string;
  statusPrefix: string;
  planDateFields: string;
  maxRows: number;
}

export const DEFAULT_SETTINGS: QgSettings = {
  includedFolders: "992-QG项目,990-日记",
  excludedFolders: "",
  statusSource: "property",
  statusProperty: "进行状态",
  statusHeading: "基本信息",
  statusPrefix: "状态：",
  planDateFields: "开始时间,结束时间,计划1,计划2,计划3,节点1,节点2,节点3",
  maxRows: 250,
};

export function splitSetting(value: string): string[] {
  return value
    .split(/[,，\n]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function isWithin(path: string, root: string): boolean {
  return path === root || path.startsWith(`${root}/`);
}

export function isIncludedPath(path: string, settings: QgSettings): boolean {
  const roots = splitSetting(settings.includedFolders);
  const excluded = splitSetting(settings.excludedFolders);
  if (excluded.some((root) => isWithin(path, root))) return false;
  return roots.length === 0 || roots.some((root) => isWithin(path, root));
}

export async function loadSettings(app: App, loadData: () => Promise<unknown>): Promise<QgSettings> {
  const stored = await loadData();
  void app;
  return { ...DEFAULT_SETTINGS, ...(stored as Partial<QgSettings> | null) };
}
