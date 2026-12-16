import { ItemView, TFile, WorkspaceLeaf } from "obsidian";
import type QgProjectWorkbenchPlugin from "./main";
import { displayName, NoteRecord, Snapshot } from "./model";
import { renderBoard } from "./ui/board";
import {
  dailyPersonNames,
  entityPersonNames,
  isOverdue,
  matchesPersonFilters,
  matchesStatusFilters,
  matchesTypeFilters,
  presetDateRange,
  recordSearchText,
  relatedDailies,
  relatedUnits,
  scheduleRange,
  today,
  upcomingDates,
} from "./ui/common";
import { RecordDetailModal } from "./ui/detail";
import { renderGantt } from "./ui/gantt";
import { renderHealth } from "./ui/health";
import { renderOverview } from "./ui/overview";
import { MultiSelectDropdown } from "./ui/searchable-select";
import { DEFAULT_TABLE_COLUMNS, renderTable } from "./ui/table";
import { Tab, UiContext, WorkbenchState } from "./ui/types";
import { renderUnitOverview } from "./ui/unit-overview";

export const VIEW_TYPE_QG_WORKBENCH = "qg-project-workbench";

const TAB_LABELS: Record<Tab, string> = {
  overview: "项目总览",
  unitOverview: "子项总览",
  board: "卡片看板",
  gantt: "Gantt",
  table: "表格",
  health: "数据体检",
};

const DATE_FILTERS: { value: string; label: string }[] = [
  { value: "", label: "全部日期" },
  { value: "overdue", label: "已逾期" },
  { value: "week", label: "本周" },
  { value: "month", label: "本月" },
  { value: "2months", label: "近2月" },
  { value: "3months", label: "近3月" },
  { value: "6months", label: "近半年" },
  { value: "none", label: "无日期" },
];

export class QgView extends ItemView {
  private state: WorkbenchState = {
    tab: "overview",
    headerCollapsed: false,
    query: "",
    projectPaths: [],
    unitPaths: [],
    overviewProjectPath: "",
    overviewUnitPath: "",
    stageFilter: "",
    entityStatusFilters: [],
    dailyStatusFilters: [],
    entityPersonFilters: [],
    dailyPersonFilters: [],
    typeFilters: [],
    dateFilter: "",
    boardMode: "unit",
    boardGroup: "status",
    collapsedBoard: new Set(),
    ganttZoom: "month",
    ganttViewport: null,
    ganttScroll: null,
    ganttCompact: false,
    collapsedProjects: new Set(),
    activityExpanded: {},
    tableMode: "daily",
    tablePage: 0,
    tableSortKey: "date",
    tableSortDirection: "desc",
    tableColumns: {
      project: [...DEFAULT_TABLE_COLUMNS.project],
      unit: [...DEFAULT_TABLE_COLUMNS.unit],
      daily: [...DEFAULT_TABLE_COLUMNS.daily],
    },
    healthSeverity: "all",
    healthType: "all",
  };
  private body!: HTMLElement;
  private stats!: HTMLElement;
  private searchInput!: HTMLInputElement;
  private projectSelect!: MultiSelectDropdown;
  private unitSelect!: MultiSelectDropdown;
  private stageSelect!: HTMLSelectElement;
  private entityStatusSelect!: MultiSelectDropdown;
  private dailyStatusSelect!: MultiSelectDropdown;
  private entityPersonSelect!: MultiSelectDropdown;
  private dailyPersonSelect!: MultiSelectDropdown;
  private typeSelect!: MultiSelectDropdown;
  private dateSelect!: HTMLSelectElement;
  private tabButtons = new Map<Tab, HTMLButtonElement>();
  private unsubscribe: (() => void) | null = null;
  private searchTimer: ReturnType<typeof setTimeout> | null = null;
  private searchTextCache = new WeakMap<NoteRecord, string>();

  constructor(leaf: WorkspaceLeaf, private readonly plugin: QgProjectWorkbenchPlugin) {
    super(leaf);
  }

  getViewType(): string {
    return VIEW_TYPE_QG_WORKBENCH;
  }

  getDisplayText(): string {
    return "QG 项目工作台";
  }

  getIcon(): string {
    return "layout-dashboard";
  }

  async onOpen(): Promise<void> {
    this.contentEl.empty();
    this.contentEl.addClass("qg-workbench");
    const viewportWidth = this.contentEl.clientWidth || window.innerWidth;
    this.state.headerCollapsed = viewportWidth < 650;
    const header = this.contentEl.createDiv({ cls: "qg-header" });
    const titleRow = header.createDiv({ cls: "qg-title-row" });
    const title = titleRow.createDiv({ cls: "qg-title" });
    title.createEl("h2", { text: "QG 项目工作台" });
    title.createSpan({ text: " PROJECT WORKBENCH", cls: "qg-title-caption" });
    this.stats = titleRow.createDiv({ cls: "qg-stats" });
    titleRow.createSpan({ text: "只读", cls: "qg-readonly-badge" });
    const refresh = titleRow.createEl("button", { text: "刷新索引", cls: "qg-secondary-button" });
    refresh.addEventListener("click", () => void this.plugin.index.build());
    const headerToggle = titleRow.createEl("button", { cls: "qg-secondary-button qg-header-toggle" });
    const headerTools = header.createDiv({ cls: "qg-header-tools" });
    const syncHeader = () => {
      const collapsed = this.state.headerCollapsed;
      headerTools.hidden = collapsed;
      header.classList.toggle("qg-header-is-collapsed", collapsed);
      headerToggle.setText(collapsed ? "展开顶部" : "收起顶部");
      headerToggle.setAttribute("aria-expanded", String(!collapsed));
      const label = collapsed ? "展开项目导航和筛选" : "收起项目导航和筛选";
      headerToggle.title = label;
      headerToggle.setAttribute("aria-label", label);
    };
    headerToggle.addEventListener("click", () => {
      this.state.headerCollapsed = !this.state.headerCollapsed;
      syncHeader();
    });
    syncHeader();

    const navigation = headerTools.createDiv({ cls: "qg-navigation" });
    for (const tab of Object.keys(TAB_LABELS) as Tab[]) {
      const button = navigation.createEl("button", { text: TAB_LABELS[tab], cls: "qg-tab" });
      button.addEventListener("click", () => {
        this.state.tab = tab;
        this.state.tablePage = 0;
        this.render();
      });
      this.tabButtons.set(tab, button);
    }

    const filters = headerTools.createDiv({ cls: "qg-filters" });
    this.searchInput = filters.createEl("input", {
      cls: "qg-search",
      attr: { type: "search", placeholder: "搜索笔记…" },
    });
    this.searchInput.addEventListener("input", () => {
      this.state.query = this.searchInput.value.trim();
      this.state.tablePage = 0;
      if (this.searchTimer) clearTimeout(this.searchTimer);
      this.searchTimer = setTimeout(() => {
        this.searchTimer = null;
        this.render();
      }, 180);
    });
    this.projectSelect = new MultiSelectDropdown(filters, "qg-project-filter", "全部项目", (values) => {
      this.state.projectPaths = values;
      this.state.unitPaths = [];
      this.state.tablePage = 0;
      this.syncFilterOptions();
      this.render();
    });
    this.stageSelect = filters.createEl("select", { cls: "qg-filter-select qg-stage-filter" });
    this.stageSelect.addEventListener("change", () => {
      this.state.stageFilter = this.stageSelect.value;
      this.state.tablePage = 0;
      this.render();
    });
    this.unitSelect = new MultiSelectDropdown(filters, "qg-unit-filter", "全部子项", (values) => {
      this.state.unitPaths = values;
      this.state.tablePage = 0;
      this.render();
    });
    this.entityStatusSelect = new MultiSelectDropdown(
      filters,
      "qg-entity-status-filter",
      "项目/子项状态",
      (values) => {
        this.state.entityStatusFilters = values;
        this.state.tablePage = 0;
        this.render();
      },
    );
    this.entityPersonSelect = new MultiSelectDropdown(
      filters,
      "qg-entity-person-filter",
      "项目/子项人员",
      (values) => {
        this.state.entityPersonFilters = values;
        this.state.tablePage = 0;
        this.render();
      },
    );
    this.dailyStatusSelect = new MultiSelectDropdown(filters, "qg-daily-status-filter", "日记状态", (values) => {
      this.state.dailyStatusFilters = values;
      this.state.tablePage = 0;
      this.render();
    });
    this.dailyPersonSelect = new MultiSelectDropdown(filters, "qg-daily-person-filter", "日记对接人", (values) => {
      this.state.dailyPersonFilters = values;
      this.state.tablePage = 0;
      this.render();
    });
    this.typeSelect = new MultiSelectDropdown(filters, "qg-type-filter", "类型", (values) => {
      this.state.typeFilters = values;
      this.state.tablePage = 0;
      this.render();
    });
    this.dateSelect = filters.createEl("select", { cls: "qg-filter-select qg-date-filter" });
    for (const option of DATE_FILTERS) {
      this.dateSelect.createEl("option", { text: option.label, value: option.value });
    }
    this.dateSelect.addEventListener("change", () => {
      this.state.dateFilter = this.dateSelect.value;
      this.state.tablePage = 0;
      this.render();
    });
    const clear = filters.createEl("button", { text: "清空", cls: "qg-secondary-button qg-clear-button" });
    clear.title = "清空搜索与筛选";
    clear.addEventListener("click", () => this.clearFilters());

    this.body = this.contentEl.createDiv({ cls: "qg-body" });
    this.unsubscribe = this.plugin.index.onChange(() => {
      this.syncFilterOptions();
      this.render();
    });
    this.syncFilterOptions();
    this.render();
  }

  async onClose(): Promise<void> {
    this.unsubscribe?.();
    this.unsubscribe = null;
    if (this.searchTimer) clearTimeout(this.searchTimer);
    this.searchTimer = null;
    this.projectSelect.destroy();
    this.unitSelect.destroy();
    this.entityStatusSelect.destroy();
    this.dailyStatusSelect.destroy();
    this.entityPersonSelect.destroy();
    this.dailyPersonSelect.destroy();
    this.typeSelect.destroy();
    this.contentEl.empty();
  }

  private clearFilters(): void {
    if (this.searchTimer) clearTimeout(this.searchTimer);
    this.searchTimer = null;
    this.state.query = "";
    this.state.projectPaths = [];
    this.state.unitPaths = [];
    this.state.overviewProjectPath = "";
    this.state.overviewUnitPath = "";
    this.state.stageFilter = "";
    this.state.entityStatusFilters = [];
    this.state.dailyStatusFilters = [];
    this.state.entityPersonFilters = [];
    this.state.dailyPersonFilters = [];
    this.state.typeFilters = [];
    this.state.dateFilter = "";
    this.state.tablePage = 0;
    this.searchInput.value = "";
    this.stageSelect.value = "";
    this.dateSelect.value = "";
    this.syncFilterOptions();
    this.render();
  }

  private syncFilterOptions(): void {
    const snapshot = this.plugin.index.getSnapshot();
    const projectPaths = new Set(snapshot.projects.map((project) => project.path));
    this.state.projectPaths = this.state.projectPaths.filter((path) => projectPaths.has(path));
    this.projectSelect.setOptions(
      snapshot.projects.map((project) => ({
        value: project.path,
        label: `${displayName(project)}${project.stage ? ` · ${project.stage}` : ""}`,
      })),
      this.state.projectPaths,
    );

    const unitOptions = snapshot.units.filter((unit) =>
      this.state.projectPaths.length === 0 || this.state.projectPaths.some((path) =>
        snapshot.projectUnits.get(path)?.has(unit.path),
      ),
    );
    const unitPaths = new Set(unitOptions.map((unit) => unit.path));
    this.state.unitPaths = this.state.unitPaths.filter((path) => unitPaths.has(path));
    this.unitSelect.setOptions(
      unitOptions.map((unit) => ({
        value: unit.path,
        label: `${displayName(unit)}${unit.stage ? ` · ${unit.stage}` : ""}`,
      })),
      this.state.unitPaths,
    );

    const all = [...snapshot.projects, ...snapshot.units, ...snapshot.dailies];
    const stages = unique(all.map((record) => record.stage));
    replaceOptions(
      this.stageSelect,
      "全部阶段",
      stages.map((value) => ({ value, label: value })),
      this.state.stageFilter,
    );
    if (this.state.stageFilter && !stages.includes(this.state.stageFilter)) this.state.stageFilter = "";
    this.stageSelect.value = this.state.stageFilter;

    const entityStatuses = unique([...snapshot.projects, ...snapshot.units].map((record) => record.status));
    this.state.entityStatusFilters = this.state.entityStatusFilters.filter((status) =>
      entityStatuses.includes(status),
    );
    this.entityStatusSelect.setOptions(
      entityStatuses.map((value) => ({ value, label: value })),
      this.state.entityStatusFilters,
    );

    const entityPeople = unique([...snapshot.projects, ...snapshot.units].flatMap(entityPersonNames));
    this.state.entityPersonFilters = this.state.entityPersonFilters.filter((name) => entityPeople.includes(name));
    this.entityPersonSelect.setOptions(
      entityPeople.map((value) => ({ value, label: value })),
      this.state.entityPersonFilters,
    );

    const dailyStatuses = unique(snapshot.dailies.map((record) => record.completion));
    this.state.dailyStatusFilters = this.state.dailyStatusFilters.filter((status) => dailyStatuses.includes(status));
    this.dailyStatusSelect.setOptions(
      dailyStatuses.map((value) => ({ value, label: value })),
      this.state.dailyStatusFilters,
    );

    const dailyPeople = unique(snapshot.dailies.flatMap(dailyPersonNames));
    this.state.dailyPersonFilters = this.state.dailyPersonFilters.filter((name) => dailyPeople.includes(name));
    this.dailyPersonSelect.setOptions(
      dailyPeople.map((value) => ({ value, label: value })),
      this.state.dailyPersonFilters,
    );

    const types = unique(snapshot.dailies.map((record) => record.noteType));
    this.state.typeFilters = this.state.typeFilters.filter((type) => types.includes(type));
    this.typeSelect.setOptions(types.map((value) => ({ value, label: value })), this.state.typeFilters);
  }

  private render(): void {
    if (!this.body) return;
    if (this.state.tab === "gantt") {
      const currentScroll = this.body.querySelector<HTMLElement>(".qg-gantt-scroll");
      if (currentScroll) {
        this.state.ganttScroll = { left: currentScroll.scrollLeft, top: currentScroll.scrollTop };
      }
    }
    for (const [tab, button] of this.tabButtons) button.classList.toggle("qg-active", tab === this.state.tab);
    const snapshot = this.plugin.index.getSnapshot();
    const loading = this.plugin.index.building ? " · 正在建立索引…" : "";
    this.stats.setText(
      `${snapshot.projects.length} 项目 · ${snapshot.units.length} 单体 · ${snapshot.dailies.length} 工作记录${loading}`,
    );
    this.body.empty();
    this.body.scrollTop = 0;
    this.body.classList.toggle("qg-body-contained", this.state.tab === "gantt" || this.state.tab === "table");
    const context: UiContext = {
      app: this.app,
      snapshot,
      settings: this.plugin.settings,
      container: this.body,
      state: this.state,
      projects: this.filteredProjects(snapshot),
      units: this.filteredUnits(snapshot),
      dailies: this.filteredDailies(snapshot),
      openRecord: (record) => new RecordDetailModal(this.app, context, record).open(),
      openPath: (path) => this.openPath(path),
      selectProject: (path) => {
        this.state.overviewProjectPath = path;
        this.render();
      },
      selectUnit: (path) => {
        this.state.overviewUnitPath = path;
        this.render();
      },
      rerender: () => this.render(),
    };
    if (this.state.tab === "overview") renderOverview(context);
    if (this.state.tab === "unitOverview") renderUnitOverview(context);
    if (this.state.tab === "board") renderBoard(context);
    if (this.state.tab === "gantt") renderGantt(context);
    if (this.state.tab === "table") renderTable(context);
    if (this.state.tab === "health") renderHealth(context);
  }

  private filteredProjects(snapshot: Snapshot): NoteRecord[] {
    const selectedProjects = new Set(this.state.projectPaths);
    return snapshot.projects.filter((project) => {
      if (selectedProjects.size > 0 && !selectedProjects.has(project.path)) return false;
      if (
        this.state.unitPaths.length > 0 &&
        !this.state.unitPaths.some((path) => snapshot.projectUnits.get(project.path)?.has(path))
      ) return false;
      return this.matches(project, snapshot);
    });
  }

  private filteredUnits(snapshot: Snapshot): NoteRecord[] {
    const selectedUnits = new Set(this.state.unitPaths);
    return snapshot.units.filter((unit) => {
      if (
        this.state.projectPaths.length > 0 &&
        !this.state.projectPaths.some((path) => snapshot.projectUnits.get(path)?.has(unit.path))
      ) return false;
      if (selectedUnits.size > 0 && !selectedUnits.has(unit.path)) return false;
      return this.matches(unit, snapshot);
    });
  }

  private filteredDailies(snapshot: Snapshot): NoteRecord[] {
    return snapshot.dailies.filter((daily) => {
      if (
        this.state.projectPaths.length > 0 &&
        !this.state.projectPaths.some((path) => snapshot.projectDailies.get(path)?.has(daily.path))
      ) return false;
      if (
        this.state.unitPaths.length > 0 &&
        !this.state.unitPaths.some((path) => snapshot.unitDailies.get(path)?.has(daily.path))
      ) return false;
      return this.matches(daily, snapshot);
    });
  }

  private matches(record: NoteRecord, snapshot: Snapshot): boolean {
    if (this.state.stageFilter && record.stage !== this.state.stageFilter) return false;
    if (!matchesStatusFilters(record, this.state.entityStatusFilters, this.state.dailyStatusFilters)) return false;
    if (!matchesPersonFilters(record, this.state.entityPersonFilters, this.state.dailyPersonFilters)) return false;
    if (!matchesTypeFilters(record, this.state.typeFilters)) return false;
    if (this.state.dateFilter && !matchesDate(record, snapshot, this.state.dateFilter)) return false;
    if (!this.state.query) return true;
    let haystack = this.searchTextCache.get(record);
    if (haystack === undefined) {
      haystack = recordSearchText(record);
      this.searchTextCache.set(record, haystack);
    }
    return haystack.includes(this.state.query.toLocaleLowerCase());
  }

  private openPath(path: string): void {
    const file = this.app.vault.getAbstractFileByPath(path);
    if (file instanceof TFile) void this.app.workspace.getLeaf(false).openFile(file);
  }
}

function unique(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))].sort((a, b) => a.localeCompare(b, "zh-CN", { numeric: true }));
}

function replaceOptions(
  select: HTMLSelectElement,
  firstLabel: string,
  options: { value: string; label: string }[],
  selected: string,
): void {
  const signature = JSON.stringify(options);
  if (select.dataset.qgOptions === signature) return;
  select.dataset.qgOptions = signature;
  select.empty();
  select.createEl("option", { text: firstLabel, value: "" });
  for (const option of options) select.createEl("option", { text: option.label, value: option.value });
  select.value = selected;
}

function matchesDate(record: NoteRecord, snapshot: Snapshot, filter: string): boolean {
  if (filter === "overdue") {
    if (isOverdue(record)) return true;
    if (record.kind === "daily") return false;
    return relatedDailies(record, snapshot).some(isOverdue) ||
      (record.kind === "project" && relatedUnits(record, snapshot).some(isOverdue));
  }
  if (filter === "none") {
    if (record.kind === "daily") return !record.date && !record.deadline;
    return !scheduleRange(record) && record.planDates.length === 0;
  }
  const range = presetDateRange(filter, today());
  if (!range) return true;
  const { start, end } = range;
  if (overlapsRecord(record, start, end)) return true;
  if (record.kind !== "daily" && relatedDailies(record, snapshot).some((daily) => overlapsRecord(daily, start, end))) {
    return true;
  }
  return record.kind === "project" && relatedUnits(record, snapshot).some((unit) => overlapsRecord(unit, start, end));
}

function overlapsRecord(record: NoteRecord, start: string, end: string): boolean {
  const dates = record.kind === "daily"
    ? [record.date, ...upcomingDates(record).map((item) => item.date)]
    : upcomingDates(record).map((item) => item.date);
  if (dates.some((date) => date && date >= start && date <= end)) return true;
  const schedule = scheduleRange(record);
  return Boolean(schedule && schedule.start <= end && schedule.end >= start);
}
