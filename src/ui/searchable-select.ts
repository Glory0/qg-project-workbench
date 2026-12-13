export interface SearchableOption {
  value: string;
  label: string;
}

export function filterSelectOptions(options: SearchableOption[], query: string): SearchableOption[] {
  const keyword = query.trim().toLocaleLowerCase();
  if (!keyword) return options;
  return options.filter((option) => option.label.toLocaleLowerCase().includes(keyword));
}

export function toggleSelectedValue(values: string[], value: string): string[] {
  const next = new Set(values);
  if (next.has(value)) next.delete(value);
  else next.add(value);
  return [...next];
}

/** 原生 details 多选下拉；候选项只在展开时渲染，避免增加索引负担。 */
export class MultiSelectDropdown {
  readonly element: HTMLDetailsElement;
  private readonly summary: HTMLElement;
  private readonly selectedBox: HTMLElement;
  private readonly clear: HTMLButtonElement;
  private readonly input: HTMLInputElement;
  private readonly list: HTMLElement;
  private options: SearchableOption[] = [];
  private selected = new Set<string>();
  private signature = "";
  private readonly onOutside = (event: Event) => {
    if (event.target instanceof Node && !this.element.contains(event.target)) this.element.open = false;
  };

  constructor(
    parent: HTMLElement,
    cls: string,
    private readonly placeholder: string,
    private readonly onChange: (values: string[]) => void,
  ) {
    this.element = parent.createEl("details", { cls: `qg-searchable-select qg-multi-select ${cls}` });
    this.summary = this.element.createEl("summary", {
      cls: "qg-filter-select qg-searchable-summary",
      text: placeholder,
    });
    const menu = this.element.createDiv({ cls: "qg-searchable-menu qg-multi-menu" });
    const searchRow = menu.createDiv({ cls: "qg-multi-search-row" });
    this.clear = searchRow.createEl("button", {
      cls: "qg-multi-clear",
      text: "×",
      attr: { type: "button", title: "清空所选", "aria-label": "清空所选" },
    });
    this.input = searchRow.createEl("input", {
      cls: "qg-searchable-input",
      attr: { type: "search", placeholder: "输入关键词筛选", "aria-label": `搜索${placeholder}` },
    });
    this.list = menu.createDiv({ cls: "qg-searchable-options" });
    this.selectedBox = menu.createDiv({ cls: "qg-multi-selected" });
    this.clear.addEventListener("click", () => {
      this.setSelected([]);
      this.onChange([]);
    });
    this.input.addEventListener("input", () => this.renderOptions());
    this.element.addEventListener("toggle", () => {
      if (!this.element.open) return;
      this.input.value = "";
      this.renderSelected();
      this.renderOptions();
      window.setTimeout(() => this.input.focus(), 0);
    });
    document.addEventListener("pointerdown", this.onOutside);
  }

  setOptions(options: SearchableOption[], selected: string[]): void {
    const signature = JSON.stringify(options);
    if (signature !== this.signature) {
      this.signature = signature;
      this.options = options;
    }
    const valid = new Set(options.map((option) => option.value));
    this.selected = new Set(selected.filter((value) => valid.has(value)));
    this.refresh();
  }

  destroy(): void {
    document.removeEventListener("pointerdown", this.onOutside);
  }

  private setSelected(values: string[]): void {
    this.selected = new Set(values);
    this.refresh();
  }

  private refresh(): void {
    const labels = this.selectedLabels();
    this.summary.setText(
      labels.length === 0 ? this.placeholder : labels.length === 1 ? labels[0] : `已选 ${labels.length} 项`,
    );
    this.summary.title = labels.join("、") || this.placeholder;
    this.clear.disabled = labels.length === 0;
    this.renderSelected();
    if (this.element.open) this.renderOptions();
  }

  private selectedLabels(): string[] {
    return [...this.selected].map((value) =>
      this.options.find((option) => option.value === value)?.label ?? value,
    );
  }

  private renderSelected(): void {
    this.selectedBox.empty();
    this.selectedBox.hidden = this.selected.size === 0;
    for (const value of this.selected) {
      const option = this.options.find((item) => item.value === value);
      if (!option) continue;
      const chip = this.selectedBox.createEl("button", {
        cls: "qg-multi-chip",
        attr: { type: "button", title: `点击取消：${option.label}` },
      });
      chip.createSpan({ text: option.label, cls: "qg-multi-chip-label" });
      chip.createSpan({ text: "×", cls: "qg-multi-chip-remove" });
      chip.addEventListener("click", () => this.toggle(value));
    }
  }

  private renderOptions(): void {
    this.list.empty();
    const matches = filterSelectOptions(this.options, this.input.value);
    for (const option of matches) this.addOption(option);
    if (matches.length === 0) {
      this.list.createDiv({ cls: "qg-searchable-empty", text: "没有匹配项" });
    }
  }

  private addOption(option: SearchableOption): void {
    const checked = this.selected.has(option.value);
    const button = this.list.createEl("button", {
      cls: `qg-searchable-option qg-multi-option ${checked ? "qg-active" : ""}`,
      attr: { type: "button", role: "checkbox", "aria-checked": String(checked) },
    });
    button.createSpan({ text: checked ? "✓" : "", cls: "qg-multi-check" });
    button.createSpan({ text: option.label, cls: "qg-multi-option-label" });
    button.title = option.label;
    button.addEventListener("click", () => this.toggle(option.value));
  }

  private toggle(value: string): void {
    const next = toggleSelectedValue([...this.selected], value);
    this.setSelected(next);
    this.onChange(next);
  }
}
