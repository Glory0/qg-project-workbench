export type NoteKind = "project" | "unit" | "daily";

export interface PlanDate {
  field: string;
  date: string;
}

export interface NoteRecord {
  path: string;
  name: string;
  kind: NoteKind;
  fields: Record<string, unknown>;
  projects: string[];
  units: string[];
  stage: string;
  status: string;
  noteType: string;
  completion: string;
  date: string;
  deadline: string;
  dc: string;
  planDates: PlanDate[];
}

export interface DailyRelation {
  unitPaths: Set<string>;
  projectPaths: Set<string>;
}

export interface Snapshot {
  records: Map<string, NoteRecord>;
  projects: NoteRecord[];
  units: NoteRecord[];
  dailies: NoteRecord[];
  dailyRelations: Map<string, DailyRelation>;
  unitDailies: Map<string, Set<string>>;
  projectDailies: Map<string, Set<string>>;
  projectUnits: Map<string, Set<string>>;
}

export interface DateRange {
  start: string;
  end: string;
}

const collator = new Intl.Collator("zh-Hans-CN", { numeric: true });

export function asValues(value: unknown): string[] {
  if (value === null || value === undefined) return [];
  const raw = Array.isArray(value) ? value : [value];
  return raw
    .flatMap((item) => {
      if (item === null || item === undefined) return [];
      return String(item)
        .split(/\r?\n/)
        .map((part) => part.trim())
        .filter(Boolean)
        .map((part) => part.replace(/^\[\[|\]\]$/g, "").split("|")[0].trim());
    })
    .filter(Boolean);
}

export function firstValue(value: unknown): string {
  return asValues(value)[0] ?? "";
}

export function parseDate(value: unknown): string {
  const match = String(value ?? "").match(/\d{4}-\d{2}-\d{2}/);
  if (!match) return "";
  const date = match[0];
  const [year, month, day] = date.split("-").map(Number);
  const timestamp = Date.UTC(year, month - 1, day);
  const parsed = new Date(timestamp);
  if (
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() !== month - 1 ||
    parsed.getUTCDate() !== day
  ) {
    return "";
  }
  return date;
}

export function dayNumber(date: string): number {
  const [year, month, day] = date.split("-").map(Number);
  return Math.floor(Date.UTC(year, month - 1, day) / 86400000);
}

export function fromDayNumber(day: number): string {
  return new Date(day * 86400000).toISOString().slice(0, 10);
}

export function compareRecords(a: NoteRecord, b: NoteRecord): number {
  return collator.compare(displayName(a), displayName(b));
}

export function displayName(record: NoteRecord): string {
  if (record.kind === "project") return record.projects[0] || record.name;
  if (record.kind === "unit") return record.units[0] || record.name;
  return record.name;
}

export function planDatesFrom(
  frontmatter: Record<string, unknown>,
  fields: string[],
): PlanDate[] {
  const dates: PlanDate[] = [];
  for (const field of fields) {
    for (const value of asValues(frontmatter[field])) {
      const date = parseDate(value);
      if (date) dates.push({ field, date });
    }
  }
  return dates.sort((a, b) => a.date.localeCompare(b.date));
}

export function rangeOf(dates: string[]): DateRange | null {
  const valid = dates.map(parseDate).filter(Boolean).sort();
  if (valid.length === 0) return null;
  return { start: valid[0], end: valid[valid.length - 1] };
}

export function extractHeadingValue(
  content: string,
  heading: string,
  prefix: string,
): string {
  if (!heading.trim()) return "";
  const lines = content.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, "").split(/\r?\n/);
  let inside = false;
  let level = 0;
  let inFence = false;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (/^(```|~~~)/.test(trimmed)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;

    const headingMatch = rawLine.match(/^(#{1,6})\s+(.+?)\s*#*\s*$/);
    if (headingMatch) {
      const nextLevel = headingMatch[1].length;
      if (inside && nextLevel <= level) break;
      if (!inside && headingMatch[2].trim() === heading.trim()) {
        inside = true;
        level = nextLevel;
      }
      continue;
    }
    if (!inside || !trimmed) continue;

    const text = trimmed
      .replace(/^[-*+]\s+/, "")
      .replace(/^\d+[.)]\s+/, "")
      .trim();
    if (prefix) {
      const variants = [prefix, prefix.replace(/：/g, ":"), prefix.replace(/:/g, "：")];
      const matched = variants.find((candidate) => text.startsWith(candidate));
      if (matched) return cleanInlineText(text.slice(matched.length).trim());
    } else {
      return cleanInlineText(text);
    }
  }
  return "";
}

function cleanInlineText(value: string): string {
  return value.replace(/(\*\*|__|==|`)/g, "").trim();
}

function intersects(a: string[], b: string[]): boolean {
  const values = new Set(a);
  return b.some((value) => values.has(value));
}

function stageMatches(a: string, b: string): boolean {
  return !a || !b || a === b;
}

function initializeRelations(snapshot: Snapshot): void {
  for (const project of snapshot.projects) {
    snapshot.projectDailies.set(project.path, new Set());
    snapshot.projectUnits.set(project.path, new Set());
  }
  for (const unit of snapshot.units) snapshot.unitDailies.set(unit.path, new Set());
  for (const daily of snapshot.dailies) {
    snapshot.dailyRelations.set(daily.path, { unitPaths: new Set(), projectPaths: new Set() });
  }
}

export function buildSnapshot(records: Iterable<NoteRecord>): Snapshot {
  const all = [...records];
  const snapshot: Snapshot = {
    records: new Map(all.map((record) => [record.path, record])),
    projects: all.filter((record) => record.kind === "project").sort(compareRecords),
    units: all.filter((record) => record.kind === "unit").sort(compareRecords),
    dailies: all
      .filter((record) => record.kind === "daily")
      .sort((a, b) => b.date.localeCompare(a.date) || compareRecords(a, b)),
    dailyRelations: new Map(),
    unitDailies: new Map(),
    projectDailies: new Map(),
    projectUnits: new Map(),
  };
  initializeRelations(snapshot);

  const projectsByName = new Map<string, NoteRecord[]>();
  for (const project of snapshot.projects) {
    const name = project.projects[0] || project.name;
    const current = projectsByName.get(name) ?? [];
    current.push(project);
    projectsByName.set(name, current);
  }

  const unitsByName = new Map<string, NoteRecord[]>();
  for (const unit of snapshot.units) {
    for (const name of unit.units) {
      const current = unitsByName.get(name) ?? [];
      current.push(unit);
      unitsByName.set(name, current);
    }
  }

  const projectsByUnit = new Map<string, NoteRecord[]>();
  for (const unit of snapshot.units) {
    const related = new Map<string, NoteRecord>();
    for (const projectName of unit.projects) {
      for (const project of projectsByName.get(projectName) ?? []) {
        if (!stageMatches(unit.stage, project.stage)) continue;
        related.set(project.path, project);
        snapshot.projectUnits.get(project.path)?.add(unit.path);
      }
    }
    projectsByUnit.set(unit.path, [...related.values()]);
  }

  for (const daily of snapshot.dailies) {
    const relation = snapshot.dailyRelations.get(daily.path);
    if (!relation) continue;

    for (const projectName of daily.projects) {
      for (const project of projectsByName.get(projectName) ?? []) {
        if (!stageMatches(daily.stage, project.stage)) continue;
        relation.projectPaths.add(project.path);
        snapshot.projectDailies.get(project.path)?.add(daily.path);
      }
    }

    for (const unitName of daily.units) {
      for (const unit of unitsByName.get(unitName) ?? []) {
        if (daily.projects.length > 0 && !intersects(daily.projects, unit.projects)) continue;
        if (!stageMatches(daily.stage, unit.stage)) continue;
        relation.unitPaths.add(unit.path);
        snapshot.unitDailies.get(unit.path)?.add(daily.path);

        for (const project of projectsByUnit.get(unit.path) ?? []) {
          relation.projectPaths.add(project.path);
          snapshot.projectDailies.get(project.path)?.add(daily.path);
        }
      }
    }
  }

  return snapshot;
}

export function emptySnapshot(): Snapshot {
  return buildSnapshot([]);
}
