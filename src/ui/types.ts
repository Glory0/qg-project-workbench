import type { App } from "obsidian";
import type { NoteRecord, Snapshot } from "../model";
import type { QgSettings } from "../settings";

export type Tab = "overview" | "unitOverview" | "board" | "gantt" | "table" | "health";
export type EntityMode = "project" | "unit" | "daily";
export type BoardMode = "unit" | "daily";
export type GanttZoom = "day" | "week" | "month" | "quarter" | "year" | "fit";
export type SortDirection = "asc" | "desc";

export interface GanttViewport {
  anchorDay: number;
  anchorRatio: number;
  scrollTop: number;
}

export interface WorkbenchState {
  tab: Tab;
  headerCollapsed: boolean;
  query: string;
  projectPaths: string[];
  unitPaths: string[];
  overviewProjectPath: string;
  overviewUnitPath: string;
  stageFilter: string;
  entityStatusFilters: string[];
  dailyStatusFilters: string[];
  entityPersonFilters: string[];
  dailyPersonFilters: string[];
  typeFilters: string[];
  dateFilter: string;
  boardMode: BoardMode;
  boardGroup: string;
  collapsedBoard: Set<string>;
  ganttZoom: GanttZoom;
  ganttViewport: GanttViewport | null;
  ganttScroll: { left: number; top: number } | null;
  ganttCompact: boolean;
  collapsedProjects: Set<string>;
  activityExpanded: Record<string, boolean>;
  tableMode: EntityMode;
  tablePage: number;
  tableSortKey: string;
  tableSortDirection: SortDirection;
  tableColumns: Record<EntityMode, string[]>;
  healthSeverity: string;
  healthType: string;
}

export interface UiContext {
  app: App;
  snapshot: Snapshot;
  settings: QgSettings;
  container: HTMLElement;
  state: WorkbenchState;
  projects: NoteRecord[];
  units: NoteRecord[];
  dailies: NoteRecord[];
  openRecord: (record: NoteRecord) => void;
  openPath: (path: string) => void;
  selectProject: (path: string) => void;
  selectUnit: (path: string) => void;
  rerender: () => void;
}
