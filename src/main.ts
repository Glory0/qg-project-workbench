import { Notice, Plugin, PluginSettingTab, Setting, TFile, App } from "obsidian";
import { QgIndex } from "./index";
import { DEFAULT_SETTINGS, QgSettings, StatusSource } from "./settings";
import { QgView, VIEW_TYPE_QG_WORKBENCH } from "./view";

export default class QgProjectWorkbenchPlugin extends Plugin {
  settings: QgSettings = { ...DEFAULT_SETTINGS };
  index: QgIndex = new QgIndex(this.app, () => this.settings);
  private rebuildTimer: ReturnType<typeof setTimeout> | null = null;

  async onload(): Promise<void> {
    this.settings = { ...DEFAULT_SETTINGS, ...((await this.loadData()) as Partial<QgSettings> | null) };
    this.index = new QgIndex(this.app, () => this.settings);

    this.registerView(VIEW_TYPE_QG_WORKBENCH, (leaf) => new QgView(leaf, this));
    this.addRibbonIcon("layout-dashboard", "打开 QG 项目工作台", () => void this.activateView());
    this.addCommand({
      id: "open-qg-workbench",
      name: "打开项目工作台",
      callback: () => void this.activateView(),
    });
    this.addCommand({
      id: "rebuild-qg-index",
      name: "重新建立项目索引",
      callback: () => void this.rebuildWithNotice(),
    });
    this.addSettingTab(new QgSettingTab(this.app, this));

    this.registerEvent(this.app.metadataCache.on("changed", (file) => this.index.queue(file)));
    this.registerEvent(
      this.app.vault.on("create", (file) => {
        if (file instanceof TFile && file.extension === "md") this.index.queue(file);
      }),
    );
    this.registerEvent(
      this.app.vault.on("delete", (file) => {
        if (file instanceof TFile) this.index.remove(file.path);
      }),
    );
    this.registerEvent(
      this.app.vault.on("rename", (file, oldPath) => {
        this.index.remove(oldPath);
        if (file instanceof TFile && file.extension === "md") this.index.queue(file);
      }),
    );

    this.app.workspace.onLayoutReady(() => void this.index.build());
  }

  onunload(): void {
    if (this.rebuildTimer) clearTimeout(this.rebuildTimer);
    this.index.destroy();
  }

  async saveSettings(rebuild = true): Promise<void> {
    await this.saveData(this.settings);
    if (rebuild) this.scheduleRebuild();
  }

  scheduleRebuild(): void {
    if (this.rebuildTimer) clearTimeout(this.rebuildTimer);
    this.rebuildTimer = setTimeout(() => {
      this.rebuildTimer = null;
      void this.index.build();
    }, 500);
  }

  private async rebuildWithNotice(): Promise<void> {
    await this.index.build();
    const snapshot = this.index.getSnapshot();
    new Notice(
      `索引完成：${snapshot.projects.length} 个项目，${snapshot.units.length} 个单体，${snapshot.dailies.length} 篇工作记录。`,
    );
  }

  async activateView(): Promise<void> {
    const existing = this.app.workspace.getLeavesOfType(VIEW_TYPE_QG_WORKBENCH)[0];
    const leaf = existing ?? this.app.workspace.getLeaf(true);
    await leaf.setViewState({ type: VIEW_TYPE_QG_WORKBENCH, active: true });
    this.app.workspace.revealLeaf(leaf);
  }
}

class QgSettingTab extends PluginSettingTab {
  constructor(app: App, private readonly plugin: QgProjectWorkbenchPlugin) {
    super(app, plugin);
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();
    containerEl.createEl("h2", { text: "QG 项目工作台" });
    containerEl.createEl("p", {
      text: "初版为只读视图，不修改笔记。日记只读取 Frontmatter；启用标题提取时，仅读取项目和单体正文。",
      cls: "setting-item-description",
    });

    new Setting(containerEl)
      .setName("索引目录")
      .setDesc("用逗号分隔。目录外文件不会进入索引；留空则读取整个库的元数据缓存。")
      .addText((text) =>
        text
          .setPlaceholder("992-QG项目,990-日记")
          .setValue(this.plugin.settings.includedFolders)
          .onChange((value) => {
            this.plugin.settings.includedFolders = value;
            void this.plugin.saveSettings();
          }),
      );

    new Setting(containerEl)
      .setName("排除目录")
      .setDesc("用逗号分隔。即使位于索引目录内，这些目录及其子目录也不会进入索引。")
      .addText((text) =>
        text
          .setPlaceholder("990-日记/测试")
          .setValue(this.plugin.settings.excludedFolders)
          .onChange((value) => {
            this.plugin.settings.excludedFolders = value;
            void this.plugin.saveSettings();
          }),
      );

    new Setting(containerEl)
      .setName("状态来源")
      .setDesc("Frontmatter 性能最好；标题段落适合沿用现有正文格式。")
      .addDropdown((dropdown) =>
        dropdown
          .addOption("property", "Frontmatter 属性")
          .addOption("heading", "标题下的段落或列表项")
          .setValue(this.plugin.settings.statusSource)
          .onChange((value) => {
            this.plugin.settings.statusSource = value as StatusSource;
            void this.plugin.saveSettings();
          }),
      );

    new Setting(containerEl)
      .setName("状态 Frontmatter 属性")
      .addText((text) =>
        text
          .setPlaceholder("进行状态")
          .setValue(this.plugin.settings.statusProperty)
          .onChange((value) => {
            this.plugin.settings.statusProperty = value;
            void this.plugin.saveSettings();
          }),
      );

    new Setting(containerEl)
      .setName("状态所在标题")
      .setDesc("例如“基本信息”。匹配标题文字，不包含 #。")
      .addText((text) =>
        text
          .setValue(this.plugin.settings.statusHeading)
          .onChange((value) => {
            this.plugin.settings.statusHeading = value;
            void this.plugin.saveSettings();
          }),
      );

    new Setting(containerEl)
      .setName("状态段落前缀")
      .setDesc("例如“状态：”。留空则读取标题下第一个非空段落或列表项。")
      .addText((text) =>
        text
          .setValue(this.plugin.settings.statusPrefix)
          .onChange((value) => {
            this.plugin.settings.statusPrefix = value;
            void this.plugin.saveSettings();
          }),
      );

    new Setting(containerEl)
      .setName("计划日期字段")
      .setDesc("用逗号分隔。插件取这些字段中的最早和最晚日期形成计划范围。")
      .addText((text) =>
        text
          .setValue(this.plugin.settings.planDateFields)
          .onChange((value) => {
            this.plugin.settings.planDateFields = value;
            void this.plugin.saveSettings();
          }),
      );

    new Setting(containerEl)
      .setName("单视图最大条目数")
      .setDesc("限制卡片、Gantt 和看板的 DOM 数量，避免大型库渲染过多内容。")
      .addSlider((slider) =>
        slider
          .setLimits(50, 500, 50)
          .setValue(this.plugin.settings.maxRows)
          .setDynamicTooltip()
          .onChange((value) => {
            this.plugin.settings.maxRows = value;
            void this.plugin.saveSettings();
          }),
      );
  }
}
