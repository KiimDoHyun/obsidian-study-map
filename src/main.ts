// 공부 지도 플러그인: 볼트의 공부 그래프 데이터로 큰 그림 지도를 옵시디언 보기(탭) 안에 띄우고,
// 개념 카드 안에서 원문 · 복습 · 기출 · 오답 노트를 옵시디언 모양 그대로 보여 준다.
// 지도 자체(모양 · 동작)는 볼트의 도구/그래프/template.html이 기준이고, src/map.generated.*는 거기서 옮긴 것이다.
import {
  App, Component, ItemView, MarkdownRenderer, Notice, Plugin, PluginSettingTab, Setting, TFile, WorkspaceLeaf, normalizePath,
} from "obsidian";
// @ts-ignore 자동 생성 JS
import { mountMap } from "./map.generated.js";
// @ts-ignore esbuild text loader 없이 문자열로 가져오려고 아래 build 단계에서 처리
import SKELETON from "./map.skeleton.html";

const VIEW = "study-map";

interface Settings {
  dataPath: string;   // 지도 데이터 JSON (볼트가 build_graph.py로 만듦)
  wrongPath: string;  // 퀴즈 오답노트
  openIn: "tab" | "split";
}
const DEFAULTS: Settings = {
  dataPath: "도구/그래프/지도 데이터.json",
  wrongPath: "퀴즈/오답노트.md",
  openIn: "tab",
};

export default class StudyMapPlugin extends Plugin {
  settings: Settings = DEFAULTS;

  async onload() {
    this.settings = Object.assign({}, DEFAULTS, await this.loadData());
    this.registerView(VIEW, (leaf) => new StudyMapView(leaf, this));
    this.addRibbonIcon("map", "공부 지도 열기", () => this.open());
    this.addCommand({ id: "open", name: "공부 지도 열기", callback: () => this.open() });
    this.addCommand({ id: "reload", name: "공부 지도 다시 읽기", callback: () => this.reloadViews() });
    this.addSettingTab(new StudyMapSettings(this.app, this));
    // 볼트에서 그래프 파일이 바뀌면(Pull · 그래프 갱신) 지도를 다시 그림
    this.registerEvent(this.app.vault.on("modify", (f) => {
      if (f.path === normalizePath(this.settings.dataPath)) this.reloadViews();
    }));
  }

  async open() {
    const ws = this.app.workspace;
    let leaf = ws.getLeavesOfType(VIEW)[0];
    if (!leaf) {
      leaf = ws.getLeaf("tab");
      await leaf.setViewState({ type: VIEW, active: true });
    }
    ws.revealLeaf(leaf);
  }

  reloadViews() {
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW)) (leaf.view as StudyMapView).mount();
  }

  /** 지도 데이터를 읽는다: 기본은 JSON 파일 하나. (예전 방식: 데이터가 든 .html도 읽을 수 있음) */
  async readData(): Promise<any> {
    const path = normalizePath(this.settings.dataPath);
    const f = this.app.vault.getAbstractFileByPath(path);
    if (!(f instanceof TFile)) throw new Error(`지도 데이터 파일이 없어요: ${this.settings.dataPath}\n볼트에서 build_graph.py(「그래프 갱신」)로 만들고 Pull해 주세요.`);
    const text = await this.app.vault.cachedRead(f);
    let data: any;
    if (f.extension === "json") data = JSON.parse(text);
    else {
      const m = text.match(/<script type="application\/json" id="graph-data">([\s\S]*?)<\/script>/);
      if (!m) throw new Error("이 파일 안에 지도 데이터가 없어요. 설정에서 「지도 데이터 파일」을 확인해 주세요.");
      data = JSON.parse(m[1].replace(/<\\\//g, "</"));
    }
    for (const k of ["nodes", "edges", "toc", "skeleton"]) if (!data[k]) throw new Error(`지도 데이터에 「${k}」가 없어요. 볼트의 build_graph.py가 최신인지 확인해 주세요.`);
    return data;
  }

  /** 파일 이름(노드 id)으로 볼트 노트 찾기 */
  find(id: string): TFile | null {
    return this.app.metadataCache.getFirstLinkpathDest(id, "");
  }

  async openNote(id: string) {
    const f = this.find(id);
    if (!f) { new Notice(`노트를 찾을 수 없어요: ${id}`); return; }
    const leaf = this.settings.openIn === "split" ? this.app.workspace.getLeaf("split") : this.app.workspace.getLeaf("tab");
    await leaf.openFile(f);
  }

  async saveSettings() { await this.saveData(this.settings); }
}

class StudyMapView extends ItemView {
  plugin: StudyMapPlugin;
  root: HTMLElement | null = null;
  notes = new Component();   // 카드 안에 그린 노트들의 수명
  lastKey = "";

  constructor(leaf: WorkspaceLeaf, plugin: StudyMapPlugin) { super(leaf); this.plugin = plugin; }
  getViewType() { return VIEW; }
  getDisplayText() { return "공부 지도"; }
  getIcon() { return "map"; }

  async onOpen() { this.addChild(this.notes); await this.mount(); }
  async onClose() { this.unmount(); }

  unmount() {
    const r = this.root as any;
    if (r && r.smCleanup) r.smCleanup();
    this.notes.unload(); this.notes = new Component(); this.addChild(this.notes);
    this.contentEl.empty();
    this.root = null;
  }

  async mount() {
    this.unmount();
    const root = this.contentEl.createDiv({ cls: "sm-root" });
    this.root = root;
    root.innerHTML = SKELETON;
    let data: any;
    try { data = await this.plugin.readData(); }
    catch (e: any) { root.querySelector("#msg")!.textContent = String(e.message || e); return; }
    const p = this.plugin;
    mountMap(root, data, {
      startKey: this.lastKey,
      onFocus: (k: string) => { this.lastKey = k; },
      openNote: (id: string) => p.openNote(id),
      renderNote: (id: string, el: HTMLElement) => this.renderNote(id, el),
      renderWrong: (id: string, el: HTMLElement) => this.renderWrong(id, el),
    });
  }

  /** 카드 안에 볼트 노트를 옵시디언 렌더러로 그린다. 노트 속 [[링크]]를 누르면 그 노트를 연다. */
  async renderNote(id: string, el: HTMLElement) {
    const f = this.plugin.find(id);
    el.empty();
    if (!f) { el.createDiv({ cls: "sm-empty", text: `노트를 찾을 수 없어요: ${id}` }); return; }
    el.addClass("markdown-rendered");
    const text = await this.app.vault.cachedRead(f);
    await MarkdownRenderer.render(this.app, text.replace(/^---\n[\s\S]*?\n---\n/, ""), el, f.path, this.notes);
    this.bindLinks(el, f.path);
  }

  /** 오답노트에서 이 개념이 나오는 표 줄만 모아 그린다. */
  async renderWrong(id: string, el: HTMLElement) {
    el.empty();
    const f = this.app.vault.getAbstractFileByPath(normalizePath(this.plugin.settings.wrongPath));
    if (!(f instanceof TFile)) { el.createDiv({ cls: "sm-empty", text: "오답노트가 없어요" }); return; }
    const lines = (await this.app.vault.cachedRead(f)).split("\n");
    const out: string[] = [];
    let head: string[] = [];
    const hit = (l: string) => l.includes(`[[${id}]]`) || l.includes(`[[${id}|`) || l.includes(`[[${id}#`);
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i];
      if (/^\|.*\|\s*$/.test(l) && /^\|\s*:?-{2,}/.test(lines[i + 1] || "")) { head = [l, lines[i + 1]]; i++; continue; }
      if (hit(l)) {
        if (l.startsWith("|")) { if (head.length) { out.push("", ...head); head = []; } out.push(l); }
        else out.push("", l);
      }
    }
    if (!out.length) { el.createDiv({ cls: "sm-empty", text: "이 개념의 오답 기록이 없어요" }); return; }
    el.addClass("markdown-rendered");
    await MarkdownRenderer.render(this.app, out.join("\n"), el, f.path, this.notes);
    this.bindLinks(el, f.path);
  }

  bindLinks(el: HTMLElement, from: string) {
    el.querySelectorAll("a.internal-link").forEach((a) => {
      a.addEventListener("click", (ev) => {
        ev.preventDefault();
        const href = (a as HTMLElement).getAttribute("data-href") || a.textContent || "";
        this.app.workspace.openLinkText(href, from, "tab");
      });
    });
  }
}

class StudyMapSettings extends PluginSettingTab {
  plugin: StudyMapPlugin;
  constructor(app: App, plugin: StudyMapPlugin) { super(app, plugin); this.plugin = plugin; }
  display() {
    const { containerEl: c } = this;
    c.empty();
    new Setting(c).setName("지도 데이터 파일").setDesc("볼트가 만드는 지도 데이터 JSON(볼트 안 경로). 이 파일만 있으면 지도가 그려져요.")
      .addText((t) => t.setValue(this.plugin.settings.dataPath).onChange(async (v) => { this.plugin.settings.dataPath = v; await this.plugin.saveSettings(); }));
    new Setting(c).setName("오답노트").setDesc("카드의 「오답」에서 읽을 노트")
      .addText((t) => t.setValue(this.plugin.settings.wrongPath).onChange(async (v) => { this.plugin.settings.wrongPath = v; await this.plugin.saveSettings(); }));
    new Setting(c).setName("「열기」로 노트를 여는 곳")
      .addDropdown((d) => d.addOption("tab", "새 탭").addOption("split", "옆 칸").setValue(this.plugin.settings.openIn)
        .onChange(async (v) => { this.plugin.settings.openIn = v as Settings["openIn"]; await this.plugin.saveSettings(); }));
  }
}
