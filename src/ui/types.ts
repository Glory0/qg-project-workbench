import type { App } from "obsidian";
import type { NoteRecord, Snapshot } from "../model";
import type { QgSettings } from "../settings";

export type Tab = "overview" | "board" | "gantt" | "table";
export type EntityMode = "project" | "unit" | "daily";
export type BoardMode = "unit" | "daily";
export type GanttZoom = "day" | "week" | "month" | "quarter" | "year" | "fit";
export type SortDirection = "asc" | "desc";

export interface WorkbenchState {
  tab: Tab;
  query: string;
  projectPath: string;
  stageFilter: string;
  statusFilter: string;
  dateFilter: string;
  boardMode: BoardMode;
  boardGroup: string;
  collapsedBoard: Set<string>;
  ganttZoom: GanttZoom;
  ganttCompact: boolean;
  collapsedProjects: Set<string>;
  activityExpanded: Record<string, boolean>;
  tableMode: EntityMode;
  tablePage: number;
  tableSortKey: string;
  tableSortDirection: SortDirection;
  tableColumns: Record<EntityMode, string[]>;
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
  rerender: () => void;
}
