// Study Map: shows the vault's big-picture study map in an Obsidian view, and draws the vault's own notes
// (source pages, reviews, questions, wrong answers) inside the concept card.
// The map itself lives in src/map/ and reads one JSON data file that the vault builds.
import { App, Component, ItemView, MarkdownRenderer, Notice, Plugin, PluginSettingTab, TFile, WorkspaceLeaf, normalizePath } from "obsidian";
import type { SettingDefinitionItem } from "obsidian";
import { mountMap } from "./map/map";
import type { MapApi, MapData } from "./map/types";

const VIEW = "study-map";
const HIDE_KEY = "study-map-hide";

interface Settings {
  dataPath: string;
  wrongPath: string;
  openIn: "tab" | "split";
}
const DEFAULTS: Settings = {
  dataPath: "도구/그래프/지도 데이터.json",
  wrongPath: "퀴즈/풀이 기록.md",
  openIn: "tab",
};

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown, d: string) => (typeof v === "string" && v.trim() ? v : d);

function toSettings(raw: unknown): Settings {
  const r = isRecord(raw) ? raw : {};
  return {
    dataPath: str(r.dataPath, DEFAULTS.dataPath),
    wrongPath: str(r.wrongPath, DEFAULTS.wrongPath),
    openIn: r.openIn === "split" ? "split" : "tab",
  };
}

/** Checks the parts the map needs; the rest of each node is optional. */
function toMapData(raw: unknown): MapData {
  if (!isRecord(raw)) throw new Error("지도 데이터가 JSON 객체가 아니에요.");
  for (const k of ["nodes", "edges", "toc"]) {
    if (!Array.isArray(raw[k])) throw new Error(`지도 데이터에 「${k}」가 없어요. 볼트의 build_graph.py가 최신인지 확인해 주세요.`);
  }
  if (!isRecord(raw.skeleton)) throw new Error("지도 데이터에 「skeleton」이 없어요. 볼트의 build_graph.py가 최신인지 확인해 주세요.");
  return raw as unknown as MapData;
}

export default class StudyMapPlugin extends Plugin {
  settings: Settings = { ...DEFAULTS };

  async onload() {
    this.settings = toSettings(await this.loadData());
    this.registerView(VIEW, (leaf) => new StudyMapView(leaf, this));
    this.addRibbonIcon("map", "공부 지도 열기", () => void this.open());
    this.addCommand({ id: "open", name: "공부 지도 열기", callback: () => void this.open() });
    this.addCommand({ id: "reload", name: "공부 지도 다시 읽기", callback: () => this.reloadViews() });
    this.addSettingTab(new StudyMapSettings(this.app, this));
    // Redraw when the data file changes (git pull, graph rebuild).
    this.registerEvent(
      this.app.vault.on("modify", (f) => {
        if (f.path === normalizePath(this.settings.dataPath)) this.reloadViews();
      }),
    );
  }

  async open() {
    const ws = this.app.workspace;
    let leaf = ws.getLeavesOfType(VIEW)[0];
    if (!leaf) {
      leaf = ws.getLeaf("tab");
      await leaf.setViewState({ type: VIEW, active: true });
    }
    await ws.revealLeaf(leaf);
  }

  reloadViews() {
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW)) {
      const view = leaf.view;
      if (view instanceof StudyMapView) void view.mount();
    }
  }

  async readData(): Promise<MapData> {
    const f = this.app.vault.getAbstractFileByPath(normalizePath(this.settings.dataPath));
    if (!(f instanceof TFile)) {
      throw new Error(`지도 데이터 파일이 없어요: ${this.settings.dataPath}\n볼트에서 build_graph.py(「그래프 갱신」)로 만들고 Pull해 주세요.`);
    }
    const parsed: unknown = JSON.parse(await this.app.vault.cachedRead(f));
    return toMapData(parsed);
  }

  /** A vault note by file name (the map's node id). */
  find(id: string): TFile | null {
    return this.app.metadataCache.getFirstLinkpathDest(id, "");
  }

  async openNote(id: string) {
    const f = this.find(id);
    if (!f) {
      new Notice(`노트를 찾을 수 없어요: ${id}`);
      return;
    }
    await this.app.workspace.getLeaf(this.settings.openIn === "split" ? "split" : "tab").openFile(f);
  }

  async saveSettings() {
    await this.saveData(this.settings);
  }
}

class StudyMapView extends ItemView {
  plugin: StudyMapPlugin;
  api: MapApi | null = null;
  notes = new Component(); // lifetime of the notes drawn inside the card
  lastKey = "";

  constructor(leaf: WorkspaceLeaf, plugin: StudyMapPlugin) {
    super(leaf);
    this.plugin = plugin;
  }
  getViewType() {
    return VIEW;
  }
  getDisplayText() {
    return "공부 지도";
  }
  getIcon() {
    return "map";
  }

  async onOpen() {
    this.addChild(this.notes);
    await this.mount();
  }
  async onClose() {
    this.unmount();
    return Promise.resolve();
  }

  unmount() {
    if (this.api) this.api.destroy();
    this.api = null;
    this.removeChild(this.notes);
    this.notes = new Component();
    this.addChild(this.notes);
    this.contentEl.empty();
  }

  async mount() {
    this.unmount();
    const root = this.contentEl.createDiv({ cls: "sm-root" });
    let data: MapData;
    try {
      data = await this.plugin.readData();
    } catch (e) {
      root.createDiv({ cls: "sm-empty", text: e instanceof Error ? e.message : String(e) });
      return;
    }
    const app = this.app;
    this.api = mountMap(root, data, {
      startKey: this.lastKey,
      onFocus: (k) => {
        this.lastKey = k;
      },
      load: (k) => (app.loadLocalStorage(k === "map.hide" ? HIDE_KEY : k) === "1" ? "1" : null),
      save: (k, v) => app.saveLocalStorage(k === "map.hide" ? HIDE_KEY : k, v),
      openNote: (id) => this.plugin.openNote(id),
      renderNote: (id, el) => this.renderNote(id, el),
      renderWrong: (id, el) => this.renderWrong(id, el),
    });
  }

  /** Draws a vault note inside the card with Obsidian's renderer. Links in it open the linked note. */
  async renderNote(id: string, el: HTMLElement) {
    const f = this.plugin.find(id);
    el.empty();
    if (!f) {
      el.createDiv({ cls: "sm-empty", text: `노트를 찾을 수 없어요: ${id}` });
      return;
    }
    el.addClass("markdown-rendered");
    const text = await this.app.vault.cachedRead(f);
    await MarkdownRenderer.render(this.app, text.replace(/^---\n[\s\S]*?\n---\n/, ""), el, f.path, this.notes);
    this.bindLinks(el, f.path);
  }

  /** Draws this concept's wrong or partly wrong answers (✕ · △ rows) from the answer log table. */
  async renderWrong(id: string, el: HTMLElement) {
    el.empty();
    const f = this.app.vault.getAbstractFileByPath(normalizePath(this.plugin.settings.wrongPath));
    if (!(f instanceof TFile)) {
      el.createDiv({ cls: "sm-empty", text: "풀이 기록이 없어요" });
      return;
    }
    const lines = (await this.app.vault.cachedRead(f)).split("\n");
    const isRow = (l: string) => /^\|.*\|\s*$/.test(l);
    const cells = (l: string) =>
      l.trim().slice(1, -1).replace(/\\\|/g, "\u0000").split("|").map((c) => c.split("\u0000").join("|").trim());
    let head: string[] = [];
    const out: string[] = [];
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i];
      if (isRow(l) && /^\|\s*:?-{2,}/.test(lines[i + 1] || "")) {
        head = [l, lines[i + 1]];
        i++;
        continue;
      }
      if (!isRow(l) || !head.length) continue;
      const c = cells(l);
      const concept = c[2] || "";
      const result = c[6] || "";
      const mine = concept.includes(`[[${id}]]`) || concept.includes(`[[${id}|`) || concept.includes(`[[${id}#`);
      if (mine && (result === "✕" || result === "△")) out.push(l);
    }
    if (!out.length) {
      el.createDiv({ cls: "sm-empty", text: "이 개념은 틀린 문제가 없어요" });
      return;
    }
    el.addClass("markdown-rendered");
    await MarkdownRenderer.render(this.app, [...head, ...out.reverse()].join("\n"), el, f.path, this.notes);
    this.bindLinks(el, f.path);
  }

  bindLinks(el: HTMLElement, from: string) {
    el.querySelectorAll("a.internal-link").forEach((a) => {
      a.addEventListener("click", (ev) => {
        ev.preventDefault();
        const href = a.getAttribute("data-href") || a.textContent || "";
        void this.app.workspace.openLinkText(href, from, "tab");
      });
    });
  }
}

class StudyMapSettings extends PluginSettingTab {
  plugin: StudyMapPlugin;
  constructor(app: App, plugin: StudyMapPlugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  getSettingDefinitions(): SettingDefinitionItem[] {
    return [
      {
        name: "지도 데이터 파일",
        desc: "볼트가 만드는 지도 데이터 JSON(볼트 안 경로). 이 파일만 있으면 지도가 그려져요.",
        control: { type: "file", key: "dataPath", defaultValue: DEFAULTS.dataPath, filter: (f) => f.extension === "json" },
      },
      {
        name: "풀이 기록",
        desc: "카드의 「오답」에서 틀린 줄(✕ · △)을 모아 볼 퀴즈 풀이 기록 노트",
        control: { type: "file", key: "wrongPath", defaultValue: DEFAULTS.wrongPath, filter: (f) => f.extension === "md" },
      },
      {
        name: "「열기」로 노트를 여는 곳",
        control: { type: "dropdown", key: "openIn", defaultValue: DEFAULTS.openIn, options: { tab: "새 탭", split: "옆 칸" } },
      },
    ];
  }

  getControlValue(key: string): unknown {
    const s = this.plugin.settings;
    return key === "dataPath" ? s.dataPath : key === "wrongPath" ? s.wrongPath : key === "openIn" ? s.openIn : undefined;
  }

  async setControlValue(key: string, value: unknown) {
    this.plugin.settings = toSettings({ ...this.plugin.settings, [key]: value });
    await this.plugin.saveSettings();
    if (key === "dataPath") this.plugin.reloadViews();
  }
}
