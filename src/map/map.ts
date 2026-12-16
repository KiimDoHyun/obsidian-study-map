// The big-picture map: a fixed radial tree drawn on a canvas, with a concept card.
// One source for both hosts: the Obsidian plugin (src/main.ts) and the vault's web page
// (built as dist/study-map.web.js, which also defines the small Obsidian DOM helpers it uses).
import { easeCubicOut, group, select, zoom as d3zoom, zoomIdentity } from "d3";
import type { ZoomTransform } from "d3";
import type { Branch, GraphNode, MapApi, MapData, MapHooks, QuizResult, TocChapter, TocSection } from "./types";
import { clean, mdTable, srcText } from "./text";

interface Base {
  key: string;
  label: string;
  kids: MNode[];
  up: MNode | null;
  a: number;
  d: number;
  r: number;
  x: number;
  y: number;
  slot: number;
}
interface RootN extends Base { kind: "root" }
interface BranchN extends Base { kind: "branch"; b: Branch }
interface SecN extends Base { kind: "sec"; loc: string }
interface ConceptN extends Base { kind: "concept"; n: GraphNode; i: number; itemNo?: number; itemName?: string }
interface NeedN extends Base { kind: "need"; loc: string; sub?: string }
type MNode = RootN | BranchN | SecN | ConceptN | NeedN;
type NewNode =
  | Omit<RootN, keyof Omit<Base, "key" | "label">> & { kids?: MNode[] }
  | Omit<BranchN, keyof Omit<Base, "key" | "label">> & { kids?: MNode[] }
  | Omit<SecN, keyof Omit<Base, "key" | "label">> & { kids?: MNode[] }
  | Omit<ConceptN, keyof Omit<Base, "key" | "label">> & { kids?: MNode[] }
  | Omit<NeedN, keyof Omit<Base, "key" | "label">> & { kids?: MNode[] };

interface Adj { o: string; k: string; dir: "in" | "out" }
interface Facet { label: string; text: string; sub: string[]; point?: boolean }
type Hit =
  | { shape: "circle"; x: number; y: number; r: number; o: MNode }
  | { shape: "rect"; x: number; y: number; w: number; h: number; o: MNode };
type View = "main" | "src" | "q" | "note" | "rev" | "wrong" | "study";
interface PillOpts { bg?: string; fg?: string; bd?: string | null; w?: number; align?: "left" | "right" | "center"; dash?: boolean; pad?: number }

const COLORS = ["bg", "ink", "sub", "rule", "pale", "red", "slate", "gray", "hi", "gold", "ok", "warn"] as const;
type Band = "lo" | "mid" | "hi" | "top" | "none";
const BANDS: { k: Band; label: string }[] = [
  { k: "lo", label: "30% 이하" },
  { k: "mid", label: "31~49%" },
  { k: "hi", label: "50~79%" },
  { k: "top", label: "80% 이상" },
  { k: "none", label: "안 풀어 봄" },
];
const bandOf = (acc: number | null | undefined): Band => (acc == null ? "none" : acc <= 30 ? "lo" : acc < 50 ? "mid" : acc < 80 ? "hi" : "top");
const NOQUIZ: QuizResult = { n: 0, rounds: 0, acc: null, recent: [], wrong: 0, gichul: { n: 0, ok: 0 } };
type ColorName = (typeof COLORS)[number];
const SAN = 'Pretendard,"Apple SD Gothic Neo","Malgun Gothic",system-ui,sans-serif';
const SER = '"Noto Serif KR",Georgia,serif';
const TAU = 2 * Math.PI;
const RAD = (d: number) => (d ? 230 + (d - 1) * 190 : 0);
const short = (s: string) => s.replace(/^PART (\d+) .*/, "PART $1").replace(/^CHAPTER (\d+) .*/, "CH $1");
const pg = (n: GraphNode) => parseInt(String(n.page || "").replace(/\D/g, ""), 10) || 999;

export function mountMap(root: HTMLElement, data: MapData, hooks: MapHooks = {}): MapApi {
  const win = root.win;
  const doc = root.doc;
  const HK = hooks.renderNote ? hooks : null;

  /* ---------- page parts ---------- */
  root.empty();
  const top = root.createEl("header", { attr: { id: "top" } });
  const row1 = top.createDiv({ cls: "row" });
  // "한 단계 위로": a small chevron drawn as SVG so it sits exactly in the middle (a "‹" glyph sits low in most fonts).
  const upBtn = row1.createEl("button", { attr: { id: "up", "aria-label": "한 단계 위로", "data-tip": "한 단계 위로" } });
  {
    const NS = "http://www.w3.org/2000/svg";
    const svg = doc.createElementNS(NS, "svg");
    svg.setAttribute("viewBox", "0 0 16 16");
    svg.setAttribute("width", "14");
    svg.setAttribute("height", "14");
    svg.setAttribute("aria-hidden", "true");
    const path = doc.createElementNS(NS, "path");
    path.setAttribute("d", "M10 3 5 8l5 5");
    path.setAttribute("fill", "none");
    path.setAttribute("stroke", "currentColor");
    path.setAttribute("stroke-width", "1.8");
    path.setAttribute("stroke-linecap", "round");
    path.setAttribute("stroke-linejoin", "round");
    svg.appendChild(path);
    upBtn.appendChild(svg);
  }
  const bc = row1.createEl("nav", { attr: { id: "bc", "aria-label": "지나온 단계" } });
  const homeBtn = row1.createEl("button", { text: "전체 지도", attr: { id: "home", "aria-label": "처음의 전체 지도로", "data-tip": "처음의 전체 지도로" } });
  // Study progress and the accuracy filter, each on its own labelled row.
  // Web app actions (random questions, save, reload) get their own row, so the progress line keeps the whole width.
  if (hooks.toolbar) hooks.toolbar(top.createDiv({ cls: "row", attr: { id: "tools" } }));
  const row3 = top.createDiv({ cls: "row", attr: { id: "learn" } });
  row3.createSpan({ cls: "rlab", text: "학습 진행" });
  const prog = row3.createDiv({ attr: { id: "prog" } });
  const chipRow = top.createDiv({ cls: "row", attr: { id: "chips" } });
  chipRow.createSpan({ cls: "rlab", text: "정답률" });
  const chips = chipRow.createDiv({ cls: "chiplist", attr: { role: "group", "aria-label": "정답률로 거르기" } });
  const stage = root.createDiv({ attr: { id: "stage" } });
  const cv = stage.createEl("canvas", { attr: { id: "cv", "aria-label": "보험계약 개념 연결 그래프. 개념을 누르면 확대되고 이어진 개념이 강조됨" } });
  const hintEl = stage.createDiv({ attr: { id: "hint" } });
  const pop = stage.createDiv({ attr: { id: "pop" } });
  pop.hidden = true;
  const ctx = cv.getContext("2d", { alpha: false });
  if (!ctx) throw new Error("이 화면에서는 지도를 그릴 수 없어요(canvas 2d 없음).");
  const cx = ctx;

  /* ---------- data → tree ---------- */
  const TOC = data.toc || [];
  const SK = data.skeleton["갈래"] || [];
  const ROOTNAME = data.skeleton.root || "보험계약";
  const index = new Map<GraphNode, number>();
  data.nodes.forEach((n, i) => index.set(n, i));
  const byId = new Map(data.nodes.map((n) => [n.id, n]));
  const concepts = data.nodes.filter((n) => n.type === "개념");
  const byLabel = new Map(concepts.map((n) => [n.label, n]));
  const adj = new Map<string, Adj[]>();
  const adjOf = (id: string) => {
    let l = adj.get(id);
    if (!l) adj.set(id, (l = []));
    return l;
  };
  for (const e of data.edges) {
    adjOf(e.s).push({ o: e.t, k: e.k, dir: "out" });
    adjOf(e.t).push({ o: e.s, k: e.k, dir: "in" });
  }
  const relNodes = (n: GraphNode, k: string) =>
    (adj.get(n.id) || []).filter((x) => x.k === k).map((x) => byId.get(x.o)).filter((x): x is GraphNode => !!x);
  const idx = (n: GraphNode) => index.get(n) ?? -1;

  const NODES = new Map<string, MNode>();
  const ALLN: MNode[] = [];
  const ALSO: [string, string][] = [];
  let needN = 0;

  function node<T extends NewNode>(p: T): MNode {
    const o = { up: null, a: 0, d: 0, r: 0, x: 0, y: 0, slot: 999, ...p, kids: p.kids || [] } as MNode;
    o.kids.forEach((k) => (k.up = o));
    NODES.set(o.key, o);
    ALLN.push(o);
    return o;
  }
  function secsOf(src: string[]) {
    const out: { part: string; ch: TocChapter; sec: TocSection | null }[] = [];
    const [p, c, s] = src;
    const P = TOC.find((x) => x.part === p);
    if (!P) return out;
    for (const C of P.chapters) {
      if (c && C.name !== c) continue;
      if (!C.secs.length) out.push({ part: p, ch: C, sec: null });
      for (const S of C.secs) {
        if (s && S.name !== s) continue;
        out.push({ part: p, ch: C, sec: S });
      }
    }
    return out;
  }
  const conceptsIn = (part: string, ch: TocChapter, sec: TocSection | null) => {
    const pre = ["손해사정이론", part, ch.name].concat(sec ? [sec.name] : []).join("/") + "/";
    return concepts.filter((n) => (n.path || "").startsWith(pre));
  };
  const itemNo = (n: GraphNode) => {
    const m = /^(\d+)_/.exec((n.path || "").split("/")[4] || "");
    return m ? +m[1] : 0;
  };
  const parentOf = (n: GraphNode) => {
    for (const x of adj.get(n.id) || [])
      if (x.k === "상위" && x.dir === "in") {
        const p = byId.get(x.o);
        if (p && p.type === "개념") return p;
      }
    return null;
  };
  const kidsOf = (n: GraphNode) =>
    (adj.get(n.id) || [])
      .filter((x) => x.k === "상위" && x.dir === "out")
      .map((x) => byId.get(x.o))
      .filter((x): x is GraphNode => !!x && x.type === "개념")
      .sort((a, b) => pg(a) - pg(b) || idx(a) - idx(b));
  function cTree(list: GraphNode[]): MNode[] {
    const set = new Set(list);
    const seen = new Set<string>();
    const mk = (n: GraphNode): MNode => {
      seen.add(n.id);
      return node({ key: "c-" + idx(n), kind: "concept", n, i: idx(n), label: n.label, kids: kidsOf(n).filter((k) => set.has(k) && !seen.has(k.id)).map(mk) });
    };
    const roots = list
      .filter((n) => {
        const p = parentOf(n);
        return !p || !set.has(p);
      })
      .sort((a, b) => (b.isItem ? 1 : 0) - (a.isItem ? 1 : 0) || pg(a) - pg(b));
    const out = roots.filter((r) => !seen.has(r.id)).map(mk);
    for (const n of list) if (!seen.has(n.id)) out.push(mk(n));
    return out;
  }
  function rows(part: string, ch: TocChapter, sec: TocSection | null): MNode[] {
    const cs = conceptsIn(part, ch, sec);
    if (!sec || !sec.items.length)
      return cs.length
        ? cTree(cs)
        : [node({ key: "n-" + ++needN, kind: "need", label: sec ? sec.name : ch.name, loc: `${short(part)} › ${short(ch.name)} · ${sec?.page || ch.page}` })];
    return sec.items.flatMap((it) => {
      const t = cTree(cs.filter((n) => itemNo(n) === it.no));
      const first = t[0];
      if (first && first.kind === "concept") {
        first.itemNo = it.no;
        first.itemName = it.name;
        return t;
      }
      return [
        node({
          key: "n-" + ++needN,
          kind: "need",
          label: `${it.no}항목${it.name ? " " + it.name : ""}`,
          sub: it.name ? "" : "항목 이름 원문 확인 전",
          loc: `${short(part)} › ${short(ch.name)} › ${sec.name.split(" ")[0]} · ${sec.page}`,
        }),
      ];
    });
  }
  function mkBranch(b: Branch): MNode {
    if (b.kids) return node({ key: "b-" + b.id, kind: "branch", b, label: b.no + " " + b.q, kids: b.kids.map(mkBranch) });
    const secs = (b.src || []).flatMap(secsOf);
    const kids =
      secs.length === 1
        ? rows(secs[0].part, secs[0].ch, secs[0].sec)
        : secs.map((s, i) =>
            node({
              key: `s-${b.id}-${i}`,
              kind: "sec",
              label: s.sec ? s.sec.name : s.ch.name,
              loc: `${short(s.part)} › ${short(s.ch.name)} · ${s.sec?.page || s.ch.page}`,
              kids: rows(s.part, s.ch, s.sec),
            }),
          );
    if (b.gap) kids.push(node({ key: "n-" + ++needN, kind: "need", label: b.gap, loc: "교재 위치 정보 필요" }));
    const o = node({ key: "b-" + b.id, kind: "branch", b, label: b.no + " " + b.q, kids });
    for (const c of b.also || []) {
      const t = byLabel.get(c);
      if (t) ALSO.push([o.key, "c-" + idx(t)]);
    }
    return o;
  }
  const tagged = (o: MNode) => o.kind === "branch" && (o.b.no.length > 1 || o.b.no === "곁");
  const nameOf = (o: MNode): string => {
    if (o.kind === "root") return ROOTNAME;
    if (o.kind === "branch") return tagged(o) ? o.b.no + " · " + o.b.q : o.b.no + " " + o.b.q;
    if (o.kind === "concept" && o.itemName) return `${o.itemNo ?? ""} ${o.itemName}`;
    return o.label;
  };

  /* ---------- layout: fixed radial tree ---------- */
  function layout(rootNode: MNode) {
    const lv = new Map<MNode, number>();
    const leaves = (o: MNode): number => {
      let v = lv.get(o);
      if (v === undefined) {
        v = o.kids.length ? o.kids.reduce((a, k) => a + leaves(k), 0) : 1;
        lv.set(o, v);
      }
      return v;
    };
    const put = (o: MNode, a0: number, a1: number, d: number) => {
      o.a = (a0 + a1) / 2;
      o.d = d;
      o.r = RAD(d);
      o.x = o.r * Math.sin(o.a);
      o.y = -o.r * Math.cos(o.a);
      if (!o.kids.length) return;
      const w = o.kids.map((k) => (d === 0 ? (k.kids.length && k.kind === "branch" && k.b.kids ? 2.6 : 1) : leaves(k)));
      const tw = w.reduce((a, b) => a + b, 0);
      let s = a0;
      o.kids.forEach((k, i) => {
        const e = s + ((a1 - a0) * w[i]) / tw;
        put(k, s, e, d + 1);
        s = e;
      });
    };
    put(rootNode, -Math.PI / 10, TAU - Math.PI / 10, 0);
    const g = (x: number) => {
      const v = Math.abs(x);
      return Math.min(v, TAU - v);
    };
    for (const [, list] of group(ALLN, (o) => o.d)) {
      list.sort((a, b) => a.a - b.a);
      list.forEach((o, i) => {
        const p = list[(i - 1 + list.length) % list.length];
        const n = list[(i + 1) % list.length];
        o.slot = list.length < 2 ? 999 : Math.min(g(o.a - p.a), g(n.a - o.a)) * o.r;
      });
    }
  }

  /* ---------- links ---------- */
  function relOf(o: MNode): MNode[] {
    if (o.kind !== "concept") return [];
    const out: MNode[] = [];
    for (const x of adj.get(o.n.id) || [])
      if (x.k === "관련") {
        const g = byId.get(x.o);
        const t = g ? NODES.get("c-" + idx(g)) : undefined;
        if (t && t !== o.up && !o.kids.includes(t) && !out.includes(t)) out.push(t);
      }
    for (const [a, b] of ALSO) {
      const other = a === o.key ? NODES.get(b) : b === o.key ? NODES.get(a) : undefined;
      if (other) out.push(other);
    }
    return out;
  }
  function hood(o: MNode) {
    const s = new Set<MNode>([o]);
    for (let x = o.up; x; x = x.up) s.add(x);
    o.kids.forEach((k) => s.add(k));
    relOf(o).forEach((k) => s.add(k));
    if (o.kind === "branch" || o.kind === "sec" || o.kind === "root") o.kids.forEach((k) => k.kids.forEach((g) => s.add(g)));
    return s;
  }

  /* ---------- colors (CSS variables on the map root) ---------- */
  const K = {} as Record<ColorName, string>;
  function readColors() {
    const cs = win.getComputedStyle(root);
    for (const t of COLORS) K[t] = cs.getPropertyValue("--" + t).trim() || "#888888";
  }

  /* ---------- state ---------- */
  const ROOT = node({ key: "root", kind: "root", label: ROOTNAME, kids: SK.map(mkBranch) });
  layout(ROOT);
  let focus: MNode = ROOT;
  let HOOD = new Set<MNode>();
  let popView: View = "main";
  let W = 0;
  let H = 0;
  let T: ZoomTransform = zoomIdentity;
  let dpr = 1;
  let hits: Hit[] = [];
  let raf = 0;

  /* ---------- drawing ---------- */
  const sx = (o: MNode) => T.applyX(o.x);
  const sy = (o: MNode) => T.applyY(o.y);
  /* Speed (user 2026-12-14: frames dropped while moving): set a font only when it changes (parsing a font string is slow),
     and keep wrapped label lines, which need many measureText calls, between frames. */
  let curFont = "";
  const setFont = (f: string) => {
    if (f !== curFont) {
      cx.font = f;
      curFont = f;
    }
  };
  const wrapCache = new Map<string, string[]>();
  function pill(x: number, y: number, t: string, fs: number, opt: PillOpts = {}) {
    const { bg = K.bg, fg = K.ink, bd = K.rule, w = 600, align = "left", dash = false, pad = 6 } = opt;
    setFont(`${w} ${fs}px ${SAN}`);
    const bw = cx.measureText(t).width + pad * 2;
    const bh = fs * 1.6;
    const x0 = align === "right" ? x - bw : align === "center" ? x - bw / 2 : x;
    cx.beginPath();
    cx.roundRect(x0, y - bh / 2, bw, bh, bh / 2);
    cx.fillStyle = bg;
    cx.fill();
    if (bd) {
      cx.setLineDash(dash ? [3, 3] : []);
      cx.strokeStyle = bd;
      cx.lineWidth = 1;
      cx.stroke();
      cx.setLineDash([]);
    }
    cx.fillStyle = fg;
    cx.textBaseline = "middle";
    cx.textAlign = "left";
    cx.fillText(t, x0 + pad, y + 1);
    cx.textBaseline = "alphabetic";
    return { x: x0, y: y - bh / 2, w: bw, h: bh };
  }
  function wrapLines(t: string, maxW: number, fs: number, w = 400) {
    const key = `${w}|${fs}|${maxW}|${t}`;
    const hit = wrapCache.get(key);
    if (hit) return hit;
    setFont(`${w} ${fs}px ${SAN}`);
    const out: string[] = [];
    let line = "";
    const m = (x: string) => cx.measureText(x).width;
    for (const word of t.split(" ")) {
      const cand = line ? line + " " + word : word;
      if (m(cand) <= maxW) {
        line = cand;
        continue;
      }
      if (line) out.push(line);
      line = "";
      if (m(word) <= maxW) {
        line = word;
        continue;
      }
      for (const ch of word) {
        if (m(line + ch) > maxW && line) {
          out.push(line);
          line = ch;
        } else line += ch;
      }
    }
    if (line) out.push(line);
    wrapCache.set(key, out);
    return out;
  }
  function link(a: MNode, b: MNode) {
    const m = (a.r + b.r) / 2;
    cx.moveTo(T.applyX(a.x), T.applyY(a.y));
    cx.bezierCurveTo(T.applyX(m * Math.sin(a.a)), T.applyY(-m * Math.cos(a.a)), T.applyX(m * Math.sin(b.a)), T.applyY(-m * Math.cos(b.a)), sx(b), sy(b));
  }
  function arc(a: MNode, b: MNode) {
    cx.moveTo(sx(a), sy(a));
    cx.quadraticCurveTo(T.applyX(((a.x + b.x) / 2) * 0.55), T.applyY(((a.y + b.y) / 2) * 0.55), sx(b), sy(b));
  }
  const nodeR = (o: MNode) =>
    o.kind === "root" ? 11 : o.kind === "branch" ? 9 : o.kind === "sec" ? 6 : o.kind === "need" ? 5 : 5 + (o.n.exam ? 1.5 : 0) + (o.kids.length ? 1 : 0);
  const exam = (o: MNode) => o.kind === "concept" && !!o.n.exam;

  function draw() {
    raf = 0;
    curFont = "";
    qzCache.clear();
    cx.setTransform(dpr, 0, 0, dpr, 0, 0);
    cx.fillStyle = K.bg;
    cx.fillRect(0, 0, W, H);
    hits = [];
    const dim = focus !== ROOT;
    /* tree lines */
    cx.lineWidth = 1;
    cx.strokeStyle = K.rule;
    cx.globalAlpha = dim ? 0.4 : 1;
    cx.beginPath();
    const off = (o: MNode) => {
      const x = sx(o);
      const y = sy(o);
      return x < -60 ? 1 : x > W + 60 ? 2 : y < -60 ? 3 : y > H + 60 ? 4 : 0;
    };
    for (const o of ALLN) {
      if (!o.up) continue;
      const a = off(o);
      if (a && a === off(o.up)) continue; // both ends past the same edge: nothing of it shows
      link(o.up, o);
    }
    cx.stroke();
    cx.globalAlpha = 1;
    if (dim) {
      /* path up + children */
      cx.strokeStyle = K.ink;
      cx.lineWidth = 2;
      cx.beginPath();
      for (let x = focus; x.up; x = x.up) link(x.up, x);
      cx.stroke();
      cx.strokeStyle = K.slate;
      cx.lineWidth = 1.6;
      cx.beginPath();
      focus.kids.forEach((k) => link(focus, k));
      cx.stroke();
      /* related (side) */
      cx.setLineDash([6, 5]);
      cx.strokeStyle = K.slate;
      cx.lineWidth = 2;
      cx.beginPath();
      relOf(focus).forEach((t) => arc(focus, t));
      cx.stroke();
      cx.setLineDash([]);
    }
    /* nodes */
    for (const o of ALLN) {
      const x = sx(o);
      const y = sy(o);
      if (x < -40 || y < -40 || x > W + 40 || y > H + 40) continue;
      const on = (!dim || HOOD.has(o)) && (!filt || o.kind !== "concept" || bandOf(qz(o).acc) === filt);
      const r = on ? nodeR(o) : 3;
      cx.globalAlpha = on ? 1 : 0.22;
      cx.beginPath();
      cx.arc(x, y, r, 0, 7);
      if (o.kind === "need") {
        cx.fillStyle = K.bg;
        cx.fill();
        cx.setLineDash([2, 2]);
        cx.strokeStyle = K.gray;
        cx.lineWidth = 1.2;
        cx.stroke();
        cx.setLineDash([]);
      } else {
        const b = o.kind === "concept" ? bandOf(qz(o).acc) : null;
        cx.fillStyle = b ? (b === "none" ? K.bg : bandColor(b)) : o.kind === "sec" ? K.bg : K.ink;
        cx.fill();
        cx.strokeStyle = b === "none" ? K.slate : o.kind === "sec" ? K.ink : exam(o) ? K.gold : K.bg;
        cx.lineWidth = b === "none" ? 1.6 : exam(o) ? 2 : 1.2;
        cx.stroke();
      }
      if (o === focus) {
        cx.beginPath();
        cx.arc(x, y, r + 5, 0, 7);
        cx.strokeStyle = K.red;
        cx.lineWidth = 2.5;
        cx.stroke();
      }
      cx.globalAlpha = 1;
      hits.push({ shape: "circle", x, y, r: Math.max(16, r + 8), o });
    }
    /* names: only branches on the whole view; once focused, only connected nodes */
    for (const o of ALLN) {
      const x = sx(o);
      const y = sy(o);
      if (x < -200 || y < -30 || x > W + 200 || y > H + 30) continue;
      const show = o === ROOT || (dim ? HOOD.has(o) : o.d <= 1 || (o.slot * T.k >= 26 && T.k > 0.9));
      if (!show || (o === focus && dim)) continue;
      if (dim && focus.kind === "concept" && o !== ROOT && !pop.hidden) continue;
      const right = Math.sin(o.a) >= -0.05;
      const fs = o.kind === "branch" ? 14 : o.d <= 1 ? 15 : 13;
      const lx = right ? x + nodeR(o) + 4 : x - nodeR(o) - 4;
      const al = right ? "left" : "right";
      const t = o.kind === "branch" && tagged(o) ? o.b.q : nameOf(o);
      let lx2 = lx;
      if (o.kind === "branch" && tagged(o)) {
        const tb = pill(lx, y, o.b.no === "곁" ? "곁가지" : o.b.no, 12, { bg: K.pale, fg: K.sub, bd: null, w: 600, align: al, pad: 5 });
        lx2 = right ? lx + tb.w + 5 : lx - tb.w - 5;
      }
      if (o === ROOT) {
        pill(x, y, t, 17, { bg: K.ink, fg: K.bg, bd: null, align: "center", pad: 10 });
        continue;
      }
      if (o.kind === "need") {
        pill(lx, y, (t.length > 16 ? t.slice(0, 15) + "…" : t) + " · 정보 필요", 12, { fg: K.sub, bd: K.gray, dash: true, w: 400, align: al });
        continue;
      }
      const mw = o.kind === "branch" && !dim ? (tagged(o) ? 80 : 104) : 170;
      const weight = o.kind === "concept" ? 500 : 700;
      const lines = wrapLines(t, mw, fs, weight).slice(0, 2);
      if (lines.length === 2 && wrapLines(t, mw, fs).length > 2) lines[1] = lines[1].slice(0, -1) + "…";
      setFont(`${weight} ${fs}px ${o.kind === "branch" ? SER : SAN}`);
      cx.textBaseline = "middle";
      cx.textAlign = al;
      cx.lineWidth = 4;
      cx.lineJoin = "round";
      lines.forEach((l, i) => {
        const ly = y + (i - (lines.length - 1) / 2) * fs * 1.25;
        // The white halo behind a name is the costliest part to paint; leave it out while the map is moving.
        if (!moving) {
          cx.strokeStyle = K.bg;
          cx.strokeText(l, lx2, ly);
        }
        cx.fillStyle = o.kind === "sec" ? K.sub : K.ink;
        cx.fillText(l, lx2, ly);
      });
      cx.textBaseline = "alphabetic";
      cx.textAlign = "left";
    }
    if (dim) drawFocus();
    offscreen();
  }

  /* the focused node: its name, and the card for a concept */
  function drawFocus() {
    const o = focus;
    const x = sx(o);
    const y = sy(o);
    const name = nameOf(o);
    pill(o.kind === "concept" ? Math.max(6, x - 14) : x, y - nodeR(o) - 22, name.length > 24 ? name.slice(0, 23) + "…" : name, 16, {
      bg: K.ink,
      fg: K.bg,
      bd: null,
      align: o.kind === "concept" ? "left" : "center",
      pad: 10,
    });
    if (o.kind === "need") {
      pill(x, y + 28, o.loc + (o.sub ? " · " + o.sub : ""), 12.5, { fg: K.sub, bd: K.gray, dash: true, w: 400, align: "center" });
      return;
    }
    if (o.kind === "concept") placePop();
  }

  /* connected nodes off screen: labels on the edge */
  function offscreen() {
    if (focus === ROOT || (focus.kind === "concept" && !pop.hidden)) return;
    const x = sx(focus);
    const y = sy(focus);
    const list: [MNode, string][] = [
      ...(focus.up ? ([[focus.up, "상위"]] as [MNode, string][]) : []),
      ...focus.kids.map((k): [MNode, string] => [k, "하위"]),
      ...relOf(focus).map((k): [MNode, string] => [k, "관련"]),
    ];
    const m = 30;
    const placed: [number, number][] = [];
    let cnt = 0;
    for (const [t, sym] of list) {
      if (cnt >= 7) break;
      const tx = sx(t);
      const ty = sy(t);
      if (tx > m && tx < W - m && ty > m && ty < H - m) continue;
      const dx = tx - x;
      const dy = ty - y;
      let s = Infinity;
      if (dx) s = Math.min(s, ((dx > 0 ? W - m : m) - x) / dx);
      if (dy) s = Math.min(s, ((dy > 0 ? H - m : m) - y) / dy);
      const px = x + dx * s;
      let py = y + dy * s;
      const step = py > H / 2 ? -28 : 28;
      for (let g = 0; g < 12 && placed.some((p) => Math.abs(p[0] - px) < 60 && Math.abs(p[1] - py) < 26); g++) py += step;
      placed.push([px, py]);
      cnt++;
      const nm = nameOf(t);
      const lab = sym + " · " + (nm.length > 12 ? nm.slice(0, 11) + "…" : nm);
      const b = pill(px, py, lab, 12.5, {
        bg: sym === "관련" ? K.pale : K.bg,
        fg: K.slate,
        bd: K.slate,
        align: px > W / 2 ? "right" : px < W / 2 - 5 ? "left" : "center",
        dash: sym === "관련",
      });
      hits.push({ shape: "rect", ...b, o: t });
    }
  }

  /* ---------- concept card ---------- */
  function placePop() {
    if (pop.hidden || focus.kind !== "concept") return;
    const topPx = Math.max(8, Math.min(H - 220, sy(focus) + 24));
    pop.setCssStyles({ top: topPx + "px", maxHeight: H - topPx - 10 + "px" });
  }
  /* ---------- terms (spec 2.2): other concepts named in a card, explained by their own note's one-line summary ---------- */
  interface Term {
    id: string;
    name: string;
    abstract: string;
    page: string;
  }
  const TERMS = new Map<string, Term>();
  const termNames: [string, Term][] = [];
  for (const n of data.nodes) {
    if (n.type !== "개념" || !n.abstract) continue;
    const t: Term = { id: n.id, name: n.label, abstract: clean(n.abstract), page: n.page || "" };
    TERMS.set(n.id, t);
    for (const nm of [n.label, ...(n.aliases || [])]) if (nm.replace(/\s/g, "").length >= 3) termNames.push([nm, t]);
  }
  termNames.sort((a, b) => b[0].length - a[0].length);
  const esc = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const TERM_RE = termNames.length
    ? new RegExp(termNames.map(([nm]) => esc(nm).replace(/\s+/g, "\\s*")).join("|"), "g")
    : null;
  const squash = (x: string) => x.replace(/\s/g, "");
  const termOf = new Map(termNames.map(([nm, t]) => [squash(nm), t]));

  /** Text with **bold**, [[links]] and other concepts' names; a known concept becomes a dotted, pressable term. */
  function rich(el: HTMLElement, raw: string, self: string) {
    const seen = new Set<string>([self]);
    const termSpan = (parent: HTMLElement, text: string, t: Term) => {
      const sp = parent.createSpan({ cls: "term", text, attr: { tabindex: "0", role: "button", "aria-label": `${t.name}: 뜻 보기` } });
      const open = (e: Event) => {
        e.stopPropagation();
        showTerm(sp, t);
      };
      sp.addEventListener("click", open);
      sp.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          open(e);
        }
      });
    };
    const plain = (parent: HTMLElement, text: string) => {
      if (!TERM_RE) return void parent.appendText(text);
      let last = 0;
      for (const m of text.matchAll(TERM_RE)) {
        const t = termOf.get(squash(m[0]));
        const at = m.index ?? 0;
        if (!t || seen.has(t.id)) continue;
        seen.add(t.id);
        if (at > last) parent.appendText(text.slice(last, at));
        termSpan(parent, m[0], t);
        last = at + m[0].length;
      }
      if (last < text.length) parent.appendText(text.slice(last));
    };
    let bold: HTMLElement | null = null;
    for (const part of raw.split(/(\*\*|\[\[[^\]]+\]\])/)) {
      if (!part) continue;
      if (part === "**") {
        bold = bold ? null : el.createEl("b");
        continue;
      }
      const into = bold || el;
      if (part.startsWith("[[")) {
        const target = part.slice(2, -2).split("|")[0].split("#")[0].trim();
        const shown = clean(part);
        const t = TERMS.get(target);
        if (t && !seen.has(t.id)) {
          seen.add(t.id);
          termSpan(into, shown, t);
        } else into.appendText(shown);
        continue;
      }
      plain(into, part);
    }
  }

  /** The dark bubble under a pressed term. */
  let tpop: HTMLElement | null = null;
  let tFor: HTMLElement | null = null;
  function hideTerm() {
    if (tpop) tpop.remove();
    tpop = null;
    tFor = null;
  }
  function showTerm(anchor: HTMLElement, t: Term) {
    if (tFor === anchor) return hideTerm();
    hideTerm();
    const box = pop.createDiv({ cls: "tpop", attr: { role: "dialog", "aria-label": t.name } });
    box.createEl("b", { text: t.name });
    box.createEl("p", { text: t.abstract });
    const row = box.createDiv({ cls: "tprow" });
    if (t.page) row.createSpan({ text: t.page });
    const target = [...NODES.values()].find((x) => x.kind === "concept" && x.n.id === t.id);
    if (target)
      row.createEl("button", { text: "개념 설명 ›" }).addEventListener("click", (e) => {
        e.stopPropagation();
        hideTerm();
        fly(target);
      });
    const pr = pop.getBoundingClientRect();
    const ar = anchor.getBoundingClientRect();
    const left = Math.max(8, Math.min(ar.left - pr.left, pr.width - 288));
    box.setCssStyles({ top: ar.bottom - pr.top + pop.scrollTop + 6 + "px", left: left + "px" });
    tpop = box;
    tFor = anchor;
  }
  pop.addEventListener("click", (e) => {
    if (tpop && !tpop.contains(e.target as Node)) hideTerm();
  });
  doc.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && tpop) hideTerm();
  });

  function facetsOf(o: ConceptN): Facet[] {
    const ol = o.n.outline || [];
    const out: Facet[] = [];
    for (const s of ol)
      for (let i = 0; i < s.items.length; i++) {
        const it = s.items[i];
        if (it.d || !it.label) continue;
        const sub: string[] = [];
        for (let j = i + 1; j < s.items.length && s.items[j].d; j++) sub.push(s.items[j].text);
        out.push({ label: it.label, text: it.text, sub, point: /시험출제/.test(s.h || "") });
      }
    if (!out.length)
      for (const s of ol)
        if (s.items.length && s.h && s.h.trim())
          out.push({ label: s.h.trim(), text: s.items.map((i) => (i.label ? i.label + " " : "") + i.text).join(" / "), sub: [] });
    return out;
  }
  const conns = (o: MNode): [MNode, string][] => [
    ...(o.up ? ([[o.up, "상위"]] as [MNode, string][]) : []),
    ...o.kids.map((k): [MNode, string] => [k, "하위"]),
    ...relOf(o).map((k): [MNode, string] => [k, "관련"]),
  ];
  const LABEL: Record<View, string> = { main: "개념 설명", src: "원문", q: "문제", note: "노트", rev: "복습", wrong: "오답", study: "문제 풀기" };

  function closeCard() {
    pop.hidden = true;
    hintEl.hidden = false;
    hintEl.setText("개념 노드를 다시 누르면 카드가 열려요");
    redraw();
  }
  function viewButton(pf: HTMLElement, v: View, text: string) {
    const b = pf.createEl("button", { text, cls: popView === v ? "on" : "", attr: { "data-r": v } });
    b.addEventListener("click", () => popRender(v));
  }

  function popRender(view?: View) {
    hideTerm();
    const o = focus;
    if (o.kind !== "concept") {
      pop.hidden = true;
      return;
    }
    popView = view ?? "main";
    const n = o.n;
    const parts = (n.path || "").split("/");
    const sub = popView !== "main";
    const pages = relNodes(n, "등장").length;
    const qs = relNodes(n, "기출").length;
    const revs = relNodes(n, "복습").length;
    pop.empty();

    /* head (stays on top): back · place · name · exam · close · view buttons */
    const ph = pop.createDiv({ cls: "ph" });
    // The card's first view is named "개념 설명" in its title line, and every way back says the same name.
    if (sub) ph.createEl("button", { cls: "bk", text: "‹ 개념 설명" }).addEventListener("click", () => popRender("main"));
    const hd = ph.createDiv();
    // Title line names the view and the concept ("개념 설명 - 1 보험과 리스크 관리"); the place sits under it, small.
    const h2 = hd.createEl("h2");
    h2.createSpan({ cls: "vk", text: LABEL[popView] });
    h2.createSpan({ cls: "vs", text: " - " });
    h2.createSpan({ text: nameOf(o) });
    hd.createDiv({ cls: "k", text: `${short(parts[1] || "")} › ${short(parts[2] || "")} · ${n.page || ""}` });
    if (n.exam && !sub) ph.createSpan({ cls: "ex", text: `기출 ${n.exam}회` });
    ph.createEl("button", { cls: "x", text: "✕", attr: { "aria-label": "카드 닫기" } }).addEventListener("click", closeCard);
    if (HK || pages || qs || hooks.study) {
      const pf = ph.createDiv({ cls: "pf" });
      if (hooks.study) viewButton(pf, "study", "문제 풀기");
      if (HK) viewButton(pf, "note", "노트");
      if (pages) viewButton(pf, "src", `원문 ${pages}`);
      if (HK && revs) viewButton(pf, "rev", `복습 ${revs}`);
      if (qs) viewButton(pf, "q", `문제 ${qs}`);
      if (HK && qz(o).wrong) viewButton(pf, "wrong", `오답 ${qz(o).wrong}`);
    }

    if (popView === "study" && hooks.study) {
      const box = pop.createDiv({ cls: "sec study" });
      hooks.study.render(n.id, box, {
        back: () => popRender("main"),
        refresh: () => {
          progress();
          redraw();
        },
      });
    } else if (sub && HK) renderVaultNotes(o);
    else if (sub) renderReader(o);
    else renderMain(o);
    pop.createDiv({ cls: "end" });
    pop.hidden = false;
    pop.scrollTop = 0;
    placePop();
  }

  /* Obsidian: real notes drawn by the plugin inside the card */
  function renderVaultNotes(o: ConceptN) {
    const n = o.n;
    const box = pop.createDiv({ cls: "sec rd" });
    if (popView === "wrong") {
      const w = box.createDiv({ cls: "nbb nbw" });
      if (hooks.renderWrong) void hooks.renderWrong(n.id, w);
      return;
    }
    const items =
      popView === "note"
        ? [n]
        : popView === "src"
          ? relNodes(n, "등장").sort((a, b) => pg(a) - pg(b))
          : popView === "rev"
            ? relNodes(n, "복습")
            : relNodes(n, "기출");
    for (const x of items) {
      const sec = box.createEl("section", { cls: "nb" });
      const h = sec.createDiv({ cls: "nbh" });
      h.createEl("b", { text: x.label || x.id });
      if (x.date) h.createSpan({ cls: "cloc", text: x.date });
      const open = h.createEl("button", { cls: "op", text: "열기", attr: { "data-open": x.id } });
      open.addEventListener("click", () => {
        if (hooks.openNote) void hooks.openNote(x.id);
      });
      const body = sec.createDiv({ cls: "nbb", attr: { "data-id": x.id } });
      if (hooks.renderNote) void hooks.renderNote(x.id, body);
    }
  }

  /* web page: source pages and questions from the data file */
  function renderReader(o: ConceptN) {
    const n = o.n;
    const box = pop.createDiv({ cls: "sec rd" });
    if (popView === "src") {
      for (const p of relNodes(n, "등장").sort((a, b) => pg(a) - pg(b))) {
        const d = box.createEl("details", { cls: "blk" });
        d.open = true;
        const s = d.createEl("summary", { text: p.label + " " });
        s.createEl("small", { cls: "cloc", text: p.date || "" });
        srcText(d.createDiv({ cls: "src" }), p.text || "");
      }
      return;
    }
    for (const q of relNodes(n, "기출")) {
      const d = box.createEl("details", { cls: "blk" });
      const s = d.createEl("summary", { text: q.label || q.id });
      s.createEl("small", { cls: "cloc", text: q.book ? "교재 평가문제" : "기출" });
      const body = d.createDiv();
      body.createDiv({ cls: "q", text: (q.q || "").replace(/\n---\s*$/, "") });
      if (q.answer) {
        const a = body.createEl("details", { cls: "ans" });
        a.createEl("summary", { text: "정답 보기" });
        a.appendText(q.answer);
      }
    }
  }

  /* the card itself */
  function renderMain(o: ConceptN) {
    const n = o.n;
    const fs = facetsOf(o);
    const cn = conns(o);
    const cnt = (k: string) => cn.filter((c) => c[1] === k).length;
    if (n.abstract) rich(pop.createEl("p", { cls: "one" }), n.abstract, n.id);
    {
      const q = qz(o);
      const line = pop.createDiv({ cls: "mstat" });
      line.createSpan({ cls: "mpill b-" + bandOf(q.acc), text: q.acc == null ? "안 풀어 봄" : `정답률 ${q.acc}%` });
      if (q.n) line.createSpan({ cls: "mcnt", text: `${q.rounds}회 · ${q.n}문제` });
      if (q.recent.length) {
        const rec = line.createSpan({ cls: "mrec", attr: { "aria-label": "최근 풀이" } });
        for (const t of q.recent) rec.createSpan({ cls: t.s >= 100 ? "mok" : t.s > 0 ? "mhalf" : "mno", text: t.s >= 100 ? "○" : t.s > 0 ? "△" : "✕" });
      }
      if (q.gichul.n) line.createSpan({ cls: "cloc", text: `기출 퀴즈 ${q.gichul.ok}/${q.gichul.n}` });
      if (q.ox && q.ox.n) line.createSpan({ cls: "cloc", text: `OX ${q.ox.ok}/${q.ox.n}` });
      if (hooks.study) line.createEl("button", { cls: "mgo", text: "문제 풀기 ›" }).addEventListener("click", () => popRender("study"));
    }
    const st = pop.createDiv({ cls: "st" });
    const stat = (v: number, label: string, cls = "") => {
      const d = st.createDiv({ cls });
      d.createEl("b", { text: String(v) });
      d.createSpan({ text: label });
    };
    stat(fs.length, "세부 항목");
    stat(cnt("하위"), "하위 개념");
    stat(cnt("관련"), "관련 개념");
    stat(n.exam || 0, "기출", n.exam ? "gold" : "");

    if (fs.length) {
      const sec = pop.createDiv({ cls: "sec" });
      const sh = sec.createEl("p", { cls: "sh" });
      sh.createSpan({ text: "세부 항목" });
      const all = sh.createEl("button", { cls: "all" });
      const ds: HTMLDetailsElement[] = [];
      for (const f of fs) {
        const cls = [/위반|예외|주의/.test(f.label) ? "warn" : "", f.point ? "pt" : ""].filter(Boolean);
        const d = sec.createEl("details", { cls });
        d.open = true;
        d.createEl("summary", { text: f.label });
        const body = d.createDiv();
        if (f.text) rich(body.createEl("p"), f.text, n.id);
        for (const x of f.sub) rich(body.createEl("p", { cls: "s" }), (/^→/.test(clean(x)) ? "" : "· ") + x, n.id);
        if (!f.text && !f.sub.length) body.createEl("p", { cls: "s", text: "(내용 없음)" });
        ds.push(d);
      }
      if (n.table) mdTable(sec.createDiv({ cls: "tbl" }), n.table, (el, c) => rich(el, c, n.id));
      const sync = () => all.setText(ds.every((d) => d.open) ? "모두 접기" : "모두 펼치기");
      all.addEventListener("click", () => {
        const open = !ds.every((d) => d.open);
        ds.forEach((d) => (d.open = open));
        sync();
      });
      ds.forEach((d) => d.addEventListener("toggle", sync));
      sync();
    }

    for (const k of ["상위", "하위", "관련"]) {
      const g = cn.filter((c) => c[1] === k);
      if (!g.length) continue;
      const sec = pop.createDiv({ cls: "sec" });
      sec.createEl("p", { text: `${k} 개념` });
      const row = sec.createDiv({ cls: "cn" });
      for (const [t] of g) {
        const cls = k === "상위" ? "up" : k === "관련" ? "rel" : "";
        const b = row.createEl("button", { cls, text: nameOf(t), attr: { "data-k": t.key } });
        b.addEventListener("click", () => fly(t));
      }
    }
  }

  let moving = false;
  const redraw = () => {
    if (!raf) raf = win.requestAnimationFrame(draw);
  };

  /* ---------- zoom · move ---------- */
  const zoom = d3zoom<HTMLCanvasElement, unknown>()
    .scaleExtent([0.12, 8])
    .on("start", () => {
      moving = true;
    })
    .on("zoom", (e: { transform: ZoomTransform }) => {
      T = e.transform;
      redraw();
    })
    .on("end", () => {
      moving = false;
      redraw();
    });
  const sel = select(cv).call(zoom).on("dblclick.zoom", null);
  const jump = (t: ZoomTransform) => zoom.transform(sel, t);
  const still = win.matchMedia("(prefers-reduced-motion:reduce)");
  function viewFor(o: MNode): ZoomTransform {
    if (o === ROOT) {
      const r = RAD(1) + 205;
      return zoomIdentity.translate(W / 2, H / 2).scale(Math.min(W, H) / (2 * r));
    }
    if (o.kind === "concept") {
      const k = 1.5;
      return zoomIdentity.translate(W * 0.14 - k * o.x, Math.max(70, H * 0.16) - k * o.y).scale(k);
    }
    const pts = [o, ...(o.up ? [o.up] : []), ...o.kids];
    o.kids.forEach((k) => pts.push(...k.kids));
    const xs = pts.map((p) => p.x);
    const ys = pts.map((p) => p.y);
    const bw = Math.max(...xs) - Math.min(...xs) + 80;
    const bh = Math.max(...ys) - Math.min(...ys) + 80;
    const k = Math.max(0.5, Math.min(Math.min(W / bw, H / bh), 2.4));
    const cxw = (Math.max(...xs) + Math.min(...xs)) / 2;
    const cyw = (Math.max(...ys) + Math.min(...ys)) / 2;
    return zoomIdentity.translate(W / 2 - k * cxw, H / 2 - k * cyw).scale(k);
  }
  /* A move that animates. While it runs, a size change (the header growing a line, say) must not snap the map:
     the fit is redone softly when the move ends (user 2026-12-14: "전체 지도" jumped in one frame). */
  let flying = false;
  let refit = false;
  function glide(t: ZoomTransform, ms: number) {
    flying = true;
    sel
      .transition()
      .duration(ms)
      .ease(easeCubicOut)
      .call((tr) => zoom.transform(tr, t))
      .on("end interrupt", () => {
        flying = false;
        if (refit) {
          refit = false;
          glide(viewFor(focus), 200);
        }
      });
  }
  function fly(o: MNode | undefined, notify = true) {
    if (!o) return;
    focus = o;
    HOOD = hood(o);
    const t = viewFor(o);
    if (still.matches) jump(t);
    else glide(t, 450);
    crumbs();
    popRender();
    redraw();
    hint();
    if (notify && hooks.onFocus) hooks.onFocus(o.key);
  }
  cv.addEventListener("click", (e) => {
    const r = cv.getBoundingClientRect();
    const px = e.clientX - r.left;
    const py = e.clientY - r.top;
    let best: Hit | null = null;
    let bd = 1e9;
    for (const h of hits)
      if (h.shape === "circle") {
        const d = Math.hypot(px - h.x, py - h.y);
        if (d <= h.r && d < bd) {
          bd = d;
          best = h;
        }
      }
    const rect = [...hits].reverse().find((h) => h.shape === "rect" && px >= h.x && px <= h.x + h.w && py >= h.y && py <= h.y + h.h);
    const h = rect ?? best;
    if (!h) return;
    if (h.o === focus && focus.kind === "concept") {
      popRender();
      hint();
      redraw();
      return;
    }
    fly(h.o);
  });

  /* ---------- quiz results: level · accuracy (filled by the vault from its answer log) ---------- */
  let filt: Band | null = null;
  const qzCache = new Map<MNode, QuizResult>();
  function qz(o: MNode): QuizResult {
    const c = qzCache.get(o);
    if (c) return c;
    const v = qzRaw(o);
    qzCache.set(o, v);
    return v;
  }
  function qzRaw(o: MNode): QuizResult {
    if (o.kind !== "concept") return NOQUIZ;
    return (hooks.quizOf && hooks.quizOf(o.n.id)) || o.n.quiz || NOQUIZ;
  }
  function bandColor(b: Band) {
    return b === "top" ? K.ok : b === "hi" ? K.slate : b === "mid" ? K.gold : b === "lo" ? K.warn : K.bg;
  }
  function progress() {
    qzCache.clear();
    const scope = focus.kind === "concept" ? focus.up || ROOT : focus;
    const cs: ConceptN[] = [];
    const walk = (x: MNode) => {
      if (x.kind === "concept") cs.push(x);
      x.kids.forEach(walk);
    };
    walk(scope);
    // Progress (quiz spec 2): concepts done at least one round (5 answers), and answers per concept on average.
    const one = cs.filter((c) => qz(c).rounds >= 1).length;
    const total = cs.reduce((a, c) => a + qz(c).n, 0);
    const per = cs.length ? total / cs.length : 0;
    const accs = cs.map((c) => qz(c).acc).filter((v): v is number => v != null);
    prog.empty();
    const bar = prog.createDiv({ cls: "pbar", attr: { "aria-label": `1회 이상 한 개념 ${one}/${cs.length}` } });
    bar.createDiv({ cls: "pfill" }).setCssStyles({ width: (100 * one) / Math.max(1, cs.length) + "%" });
    const avg = accs.length ? ` · 평균 정답률 ${Math.round(accs.reduce((a, v) => a + v, 0) / accs.length)}%` : "";
    prog.createSpan({ cls: "ptxt", text: `1회 이상 ${one}/${cs.length}개념 · 개념당 평균 ${per.toFixed(1)}문제${avg}` });
    chips.empty();
    for (const b of BANDS) {
      const n = cs.filter((x) => bandOf(qz(x).acc) === b.k).length;
      const btn = chips.createEl("button", { cls: "chip", attr: { "aria-pressed": String(filt === b.k), "data-band": b.k } });
      btn.createEl("i", { cls: "b-" + b.k });
      btn.appendText(`${b.label} ${n}`);
      btn.setAttribute("aria-label", `정답률 ${b.label} 개념 ${n}개만 보기`);
      btn.addEventListener("click", () => {
        filt = filt === b.k ? null : b.k;
        progress();
        redraw();
      });
    }
    edges(chips);
  }

  /** Rows that scroll sideways fade at the edge that has more to see (quiz spec · user 2026-12-14). */
  function edges(el: HTMLElement) {
    const more = el.scrollWidth - el.clientWidth > 2;
    el.classList.toggle("fl", more && el.scrollLeft > 2);
    el.classList.toggle("fr", more && el.scrollLeft + el.clientWidth < el.scrollWidth - 2);
  }
  for (const el of [bc, chips]) {
    el.addEventListener("scroll", () => edges(el), { passive: true });
    // A mouse wheel moves these rows sideways too: down → right, up → left (user 2026-12-14).
    el.addEventListener(
      "wheel",
      (e) => {
        if (el.scrollWidth - el.clientWidth <= 2 || Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
        e.preventDefault();
        el.scrollLeft += e.deltaY * (e.deltaMode === 1 ? 16 : 1);
      },
      { passive: false },
    );
  }

  /* ---------- breadcrumbs · tools ---------- */
  function crumbs() {
    progress();
    const path: MNode[] = [];
    for (let x: MNode | null = focus; x; x = x.up) path.unshift(x);
    bc.empty();
    path.forEach((x, i) => {
      if (i) bc.createEl("i", { text: "›" });
      const b = bc.createEl("button", { text: nameOf(x), cls: x === focus ? "cur" : "", attr: { "data-k": x.key } });
      if (x === focus) b.setAttribute("aria-current", "location");
      b.addEventListener("click", () => fly(x));
    });
    bc.scrollLeft = bc.scrollWidth;
    edges(bc);
    upBtn.disabled = !focus.up;
  }
  function hint() {
    hintEl.hidden = focus !== ROOT;
    hintEl.setText(
      focus === ROOT ? "노드를 누르면 확대되고 이어진 개념이 강조돼요" : focus.kind === "concept" ? "개념 노드를 다시 누르면 카드가 열려요" : "안쪽 노드를 누르면 더 들어가요",
    );
  }
  upBtn.addEventListener("click", () => {
    if (focus.up) fly(focus.up);
  });
  homeBtn.addEventListener("click", () => fly(ROOT));

  /* ---------- size · theme ---------- */
  function size() {
    const r = stage.getBoundingClientRect();
    W = r.width;
    H = r.height;
    dpr = win.devicePixelRatio || 1;
    cv.width = W * dpr;
    cv.height = H * dpr;
    redraw();
  }
  const ro = new ResizeObserver(() => {
    size();
    edges(bc);
    edges(chips);
    if (flying) refit = true;
    else jump(viewFor(focus));
  });
  ro.observe(stage);
  const mo = new MutationObserver(() => {
    readColors();
    redraw();
  });
  mo.observe(doc.body, { attributes: true, attributeFilter: ["class"] });

  /* ---------- start ---------- */
  size();
  readColors();
  HOOD = hood(ROOT);
  jump(viewFor(ROOT));
  crumbs();
  hint();
  const start = NODES.get(hooks.startKey || "");
  if (start && start !== ROOT) win.setTimeout(() => fly(start, false), 250);
  void doc.fonts.ready.then(redraw);

  const api: MapApi = {
    ready: true,
    state: () => ({
      focus: focus.key,
      kind: focus.kind,
      card: !pop.hidden,
      cardView: popView,
      crumbs: Array.from(bc.querySelectorAll("button")).map((b) => b.textContent || ""),
      filter: filt,
      k: T.k,
    }),
    pos: (key) => {
      const o = NODES.get(key);
      const r = cv.getBoundingClientRect();
      return o ? { x: r.left + sx(o), y: r.top + sy(o), wx: o.x, wy: o.y } : null;
    },
    keys: () => ALLN.map((o) => ({ key: o.key, kind: o.kind, name: nameOf(o), id: o.kind === "concept" ? o.n.id : null, up: o.up ? o.up.key : null, d: o.d })),
    branches: () => ROOT.kids.map((o) => o.key),
    go: (key) => fly(NODES.get(key) || ROOT, false),
    focusConcept: (id, card = null) => {
      const o = [...NODES.values()].find((x) => x.kind === "concept" && x.n.id === id);
      if (!o) return;
      fly(o);
      if (!card) {
        pop.hidden = true;
        hintEl.hidden = true;
        redraw();
      } else if (card === "study" && hooks.study) popRender("study");
    },
    refresh: () => {
      progress();
      redraw();
      if (!pop.hidden && popView === "main") popRender("main");
    },
    destroy: () => {
      ro.disconnect();
      mo.disconnect();
      if (raf) win.cancelAnimationFrame(raf);
      sel.on(".zoom", null);
      root.empty();
    },
  };
  return api;
}
