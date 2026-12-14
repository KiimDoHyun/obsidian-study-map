// The web app's study view (concept card → 공부하기): practice questions with grading by Claude, and "ask Claude".
// Rules: the vault's 도구/퀴즈/기준.md (2 difficulty · rounds, 3 question bank, 3.1 no guessing patterns, 6 web app).
import type { GraphNode, MapData, QuizResult, StudyContext } from "../map/types";
import { countTries, type LevelTry, type QuizSpec } from "./levels";
import { clean } from "../map/text";

/* ---------- platform (Claude artifact page) ---------- */
type Msg = { role: "user" | "assistant"; content: string };
interface SampleOpts {
  onText?: (p: { text: string }) => void;
  modelTier?: "quick" | "default" | "complex";
  cache?: boolean;
}
interface Sample {
  (input: string | Msg[], opts?: SampleOpts): Promise<{ text: string; truncated: boolean }>;
  json: (input: string | Msg[], opts?: SampleOpts) => Promise<unknown>;
}
interface Snap {
  id: string;
  data: () => Record<string, unknown> | undefined;
}
interface Coll {
  doc: (id?: string) => { set: (d: Record<string, unknown>) => Promise<void> };
  where: (f: string, op: string, v: unknown) => { get: () => Promise<{ docs: Snap[] }> };
  get: () => Promise<{ docs: Snap[] }>;
}
interface Db {
  collection: (path: string) => Coll;
}
interface ClaudeGlobal {
  use: (name: string) => Promise<unknown>;
}

/* ---------- data ---------- */
export interface BankQuestion {
  ref: string;
  concept: string;
  lv: number | "OX";
  q: string;
  opts: string[];
  answer: string;
  allow: string[];
  keys: string[];
  changed: string;
  src: string;
  lastOk: string | null;
  lastResult: string | null;
  lastAsked?: string | null;
}
export interface Bank {
  spec: QuizSpec;
  app?: { syncTrigger?: string };
  questions: BankQuestion[];
}
interface Try {
  date: string;
  time: string;
  concept: string;
  q: string;
  lv: number | "OX";
  answer: string;
  result: "○" | "△" | "✕";
  score: number;
  memo: string;
  synced: boolean;
}

const LEVELS = ["", "이름 고르기", "이름 쓰기", "빈칸 고르기", "빈칸 쓰기", "직접 설명"];
const pad = (n: number) => String(n).padStart(2, "0");
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const nowTime = () => {
  const d = new Date();
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const norm = (t: string) => t.replace(/\s+/g, "").toLowerCase();
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown) => (typeof v === "string" ? v : "");
const strs = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
const shuffle = <T,>(a: T[]) => {
  const b = a.slice();
  for (let i = b.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [b[i], b[j]] = [b[j], b[i]];
  }
  return b;
};
const daysSince = (d: string) => (new Date(today() + "T00:00:00").getTime() - new Date(d + "T00:00:00").getTime()) / 86400000;
const ansText = (q: BankQuestion) => q.answer;

/** One round: one concept, `spec.round` questions of random difficulty (quiz spec 2). */
interface Round {
  id: string;
  diff: Diff;
  qs: BankQuestion[];
  i: number;
}

/** sample.json with a fallback: the platform rejects with a plain {code, message, text?} object, not an Error. */
const parseLoose = (t: string): unknown => {
  const body = t.replace(/^[\s\S]*?```(?:json)?\s*/, "").replace(/```[\s\S]*$/, "");
  const a = body.indexOf("{");
  const b = body.lastIndexOf("}");
  if (a < 0 || b <= a) throw new Error("답에서 JSON을 찾지 못했어요");
  return JSON.parse(body.slice(a, b + 1)) as unknown;
};
/** A short message for the screen, with the full reason kept for "why?" (folded). */
export class StudyError extends Error {
  constructor(
    message: string,
    public detail = "",
  ) {
    super(message);
  }
}
const errText = (e: unknown) =>
  e instanceof Error ? e.message : isObj(e) ? [str(e.code), str(e.message)].filter(Boolean).join(": ") || "알 수 없는 오류" : String(e);
async function askJson(sample: Sample, input: string, opts: SampleOpts): Promise<unknown> {
  try {
    return await sample.json(input, opts);
  } catch (e) {
    const code = isObj(e) ? str(e.code) : "";
    if (isObj(e) && str(e.text)) {
      try {
        return parseLoose(str(e.text));
      } catch {
        // fall through to one plain call
      }
    }
    if (code === "rate_limited" || code === "not_granted") throw new Error(errText(e));
    try {
      const r = await sample(input + "\n\n(다른 말 없이 JSON 하나만 답한다.)", opts);
      return parseLoose(r.text);
    } catch (e2) {
      throw new Error(`${errText(e)} / 다시 시도: ${errText(e2)}`);
    }
  }
}

/** "문제를 만들지 못했어요 ⌄": the reason unfolds when the line is pressed. */
export function foldErr(el: HTMLElement, short: string, detail: string) {
  if (!detail) return el.createEl("p", { cls: "s errs", text: short });
  const d = el.createEl("details", { cls: "errd" });
  d.createEl("summary", { text: short });
  d.createDiv({ cls: "s", text: detail });
  return d;
}

export type Diff = "easy" | "mid" | "hard";
export const DIFFS: { k: Diff; name: string; desc: string }[] = [
  { k: "easy", name: "쉬움", desc: "OX만" },
  { k: "mid", name: "중간", desc: "OX · 객관식 · 빈칸" },
  { k: "hard", name: "어려움", desc: "주관식 · 직접 설명까지" },
];

export class Study {
  private sample: Sample | null = null;
  private db: Db | null = null;
  private tries: Try[] = [];
  private gen: BankQuestion[] = [];
  private byId: Map<string, GraphNode>;
  private ready: Promise<void>;
  private onChange: () => void = () => undefined;

  constructor(
    private data: MapData,
    private bank: Bank,
    claude: ClaudeGlobal | undefined,
  ) {
    this.byId = new Map(data.nodes.map((n) => [n.id, n]));
    this.ready = this.connect(claude);
  }

  /** Answers made in the app that are not in the vault yet. */
  pending() {
    return this.tries.length;
  }

  setOnChange(f: () => void) {
    this.onChange = f;
  }

  private async connect(claude: ClaudeGlobal | undefined) {
    if (!claude) return;
    const [sample, db] = await Promise.all([claude.use("sample").catch(() => null), claude.use("db").catch(() => null)]);
    this.sample = (sample as Sample | null) || null;
    this.db = (db as Db | null) || null;
    if (!this.db) return;
    try {
      const [t, g] = await Promise.all([this.db.collection("tries").where("synced", "==", false).get(), this.db.collection("gen").get()]);
      this.tries = t.docs.map((d) => d.data()).filter(isObj).map((d) => d as unknown as Try);
      this.tries.sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
      this.gen = g.docs
        .map((d) => d.data())
        .filter(isObj)
        .filter((d) => !d.moved)
        .map((d) => d as unknown as BankQuestion);
      this.onChange();
    } catch {
      // The store can't be reached now: the app still works, answers are kept on this screen only.
      this.db = null;
    }
  }

  /* ---------- results ---------- */
  quizOf(id: string): QuizResult | undefined {
    const n = this.byId.get(id);
    const base = n && n.quiz;
    const mine = this.tries.filter((t) => t.concept === id);
    if (!mine.length) return base;
    const hist: LevelTry[] = [...((base && base.hist) || [])];
    for (const t of mine) hist.push({ d: t.date, lv: t.lv, s: t.score });
    const st = countTries(hist, this.bank.spec);
    const ox = mine.filter((t) => t.lv === "OX");
    return {
      n: st.n,
      rounds: st.rounds,
      acc: st.acc,
      recent: hist.slice(-5),
      hist,
      wrong: ((base && base.wrong) || 0) + mine.filter((t) => t.result !== "○").length,
      gichul: (base && base.gichul) || { n: 0, ok: 0 },
      ox: { n: ((base && base.ox && base.ox.n) || 0) + ox.length, ok: ((base && base.ox && base.ox.ok) || 0) + ox.filter((t) => t.result === "○").length },
    };
  }

  /* ---------- context sent to Claude: only this concept's note and its source pages ---------- */
  /** Printed text only: my handwritten notes (「필기 (n)」 boxes, <sup>(n)</sup>) and marks are taken out (사용자 지시 2026-12-14). */
  private static printed(t: string) {
    const out: string[] = [];
    let memo = false;
    for (const line of t.split("\n")) {
      if (/^>\s*\[!memo\]/.test(line)) {
        memo = true;
        continue;
      }
      if (memo && line.startsWith(">")) continue;
      memo = false;
      out.push(line.replace(/\s*<sup>\(\d+\)<\/sup>/g, "").replace(/<\/?(u|mark)>/g, ""));
    }
    return out.join("\n");
  }

  private context(id: string, quiz = false) {
    const n = this.byId.get(id);
    if (!n) return "";
    const lines = [`# 개념: ${n.label}`, n.abstract ? `한 줄 요약: ${clean(n.abstract)}` : ""];
    for (const s of n.outline || []) {
      lines.push(`## ${s.h}`);
      for (const it of s.items) lines.push(`${"  ".repeat(it.d)}- ${it.label ? it.label + ": " : ""}${it.text}`);
    }
    if (n.table) lines.push(n.table);
    const pages = this.data.edges
      .filter((e) => e.k === "등장" && (e.s === id || e.t === id))
      .map((e) => this.byId.get(e.s === id ? e.t : e.s))
      .filter((p): p is GraphNode => !!p && p.type === "원문");
    for (const p of pages) lines.push(`\n=== 원문 노트 이름: ${p.id} (근거쪽은 「${p.id}#그 문장 바로 위의 ## ~ ##### 제목 글자」) ===\n${(quiz ? Study.printed(p.text || "") : p.text || "").slice(0, 6000)}`);
    return lines.filter(Boolean).join("\n");
  }

  private neighbours(id: string) {
    const n = this.byId.get(id);
    const pre = (n && n.path ? n.path.split("/").slice(0, 4).join("/") : "") + "/";
    return this.data.nodes.filter((x) => x.type === "개념" && x.id !== id && (x.path || "").startsWith(pre)).map((x) => x.label);
  }

  /* ---------- picking (quiz spec 2: reuse questions) ---------- */
  private lastAsked(q: BankQuestion) {
    const mine = this.tries.filter((t) => t.q === q.ref).map((t) => t.date);
    return [q.lastAsked || null, ...mine].filter((x): x is string => !!x).sort().pop() || null;
  }

  /** A question to ask again, or null when a new one should be made. */
  private pick(id: string, lv: number | "OX", used: Set<string>, usedAns: Set<string>): BankQuestion | null {
    const S = this.bank.spec;
    const all = [...this.bank.questions, ...this.gen].filter((q) => q.concept === id && q.lv === lv);
    if (all.length < S.bankPerLevel) return null;
    const objective = lv === 1 || lv === 3;
    const ok = all.filter((q) => {
      const d = this.lastAsked(q);
      return (!d || daysSince(d) >= S.reuseGapDays) && !used.has(q.ref) && !(objective && usedAns.has(ansText(q)));
    });
    ok.sort((a, b) => (this.lastAsked(a) || "").localeCompare(this.lastAsked(b) || ""));
    return ok[0] || null;
  }

  /** Any question of this concept · level not yet in this round (when making failed). */
  private anyOf(id: string, lv: number | "OX", used: Set<string>) {
    return [...this.bank.questions, ...this.gen].find((q) => q.concept === id && q.lv === lv && !used.has(q.ref)) || null;
  }

  /** Plans one round: random difficulties, reuse what can be reused, make the rest in one call. */
  private async plan(id: string, diff: Diff, status: (t: string) => void = () => undefined): Promise<Round> {
    const S = this.bank.spec;
    const kinds = S.modes[diff];
    const lvs: (number | "OX")[] = Array.from({ length: S.round }, () => kinds[Math.floor(Math.random() * kinds.length)]);
    const used = new Set<string>();
    const usedAns = new Set<string>();
    const slots: (BankQuestion | null)[] = lvs.map((lv) => {
      const q = this.pick(id, lv, used, usedAns);
      if (q) {
        used.add(q.ref);
        if (lv === 1 || lv === 3) usedAns.add(ansText(q));
      }
      return q;
    });
    const missing = lvs.filter((_, i) => !slots[i]);
    if (missing.length) {
      let made: BankQuestion[] = [];
      try {
        made = await this.make(id, missing, status);
      } catch (e) {
        if (slots.every((x) => !x) && !missing.some((lv) => this.anyOf(id, lv, used))) throw e;
      }
      // Fill the round: questions that failed checking are made once more (quiz spec 6.1-2).
      const take = (i: number) => made.findIndex((q) => q.lv === lvs[i] && !used.has(q.ref));
      const still = lvs.filter((_, i) => !slots[i]);
      const short: (number | "OX")[] = [];
      for (const lv of new Set(still)) {
        const need = still.filter((x) => x === lv).length - made.filter((q) => q.lv === lv).length;
        for (let k = 0; k < need; k++) short.push(lv);
      }
      if (short.length) {
        try {
          status(`검증에서 걸린 ${short.length}문제를 다시 만드는 중`);
          made = made.concat(await this.make(id, short, status));
        } catch {
          // fewer questions this round
        }
      }
      for (let i = 0; i < slots.length; i++) {
        if (slots[i]) continue;
        const k = take(i);
        const q = k >= 0 ? made[k] : this.anyOf(id, lvs[i], used);
        if (q) {
          used.add(q.ref);
          slots[i] = q;
        }
      }
    }
    const qs = slots.filter((x): x is BankQuestion => !!x);
    if (!qs.length) throw new StudyError("문제를 만들지 못했어요", "검증을 통과한 문제가 없어요");
    return { id, diff, qs, i: 0 };
  }

  /** Rounds in progress, one per concept · difficulty (kept when the card is closed), and the next one made ahead (6.1-2). */
  private rounds = new Map<string, Round>();
  private ahead: { id: string; diff: Diff; p: Promise<Round> } | null = null;
  /** The random study (quiz spec 2): its difficulty and the concept it is on. Lives until "그만 풀기" or "끝내기". */
  private rs: { diff: Diff; id: string } | null = null;
  private onRandom: () => void = () => undefined;
  /** Where the random study panel lives, and how to move the map (set by index.ts). */
  private host: { stage: HTMLElement; focus: (id: string, card: "main" | null) => void; refresh: () => void } | null = null;
  private panel: HTMLElement | null = null;

  setHost(h: { stage: HTMLElement; focus: (id: string, card: "main" | null) => void; refresh: () => void }) {
    this.host = h;
  }

  setOnRandom(f: () => void) {
    this.onRandom = f;
  }

  /** For the header button: the running random study, if any. */
  randomState(): { diff: Diff; id: string; label: string; i: number; n: number } | null {
    if (!this.rs) return null;
    const r = this.rounds.get(`${this.rs.id}|${this.rs.diff}`);
    const n = this.byId.get(this.rs.id);
    return { diff: this.rs.diff, id: this.rs.id, label: n ? n.label : this.rs.id, i: r ? r.i : 0, n: r ? r.qs.length : this.bank.spec.round };
  }

  resumeRandom() {
    if (this.rs) this.showPanel();
  }

  endRandom() {
    this.rs = null;
    this.hidePanel();
    this.onRandom();
  }

  /** Random study panel (quiz spec 6.1): its own window over the map, not the concept card. */
  private hidePanel() {
    if (this.panel) this.panel.hidden = true;
  }

  private showPanel() {
    const h = this.host;
    const rs = this.rs;
    if (!h || !rs) return;
    h.focus(rs.id, null);
    if (!this.panel) this.panel = h.stage.createDiv({ cls: "rpanel", attr: { role: "dialog", "aria-label": "랜덤 공부" } });
    const p = this.panel;
    p.empty();
    p.hidden = false;
    const n = this.byId.get(rs.id);
    const d = DIFFS.find((x) => x.k === rs.diff);
    const head = p.createDiv({ cls: "rph" });
    const t = head.createDiv({ cls: "rpt" });
    t.createEl("h2", { text: `랜덤 공부 · ${d ? d.name : ""}` });
    const parts = ((n && n.path) || "").split("/");
    t.createDiv({ cls: "k", text: `지금 개념: ${n ? n.label : rs.id} · ${parts.slice(1, 3).map((x) => x.replace(/^(PART|CHAPTER) (\d+).*$/, (_m, a: string, b: string) => (a === "PART" ? "PART " : "CH ") + b)).join(" › ")}${n && n.page ? " · " + n.page : ""}` });
    const acts = head.createDiv({ cls: "rpa" });
    acts.createEl("button", { text: "개념 설명", attr: { title: "이 개념의 카드를 열어요(랜덤 공부는 접어 둠)" } }).addEventListener("click", () => {
      this.hidePanel();
      h.focus(rs.id, "main");
    });
    acts.createEl("button", { text: "접기", attr: { title: "위의 「이어하기」로 다시 열어요" } }).addEventListener("click", () => this.hidePanel());
    acts.createEl("button", { cls: "end", text: "끝내기" }).addEventListener("click", () => this.endRandom());
    const body = p.createDiv({ cls: "rpb study" });
    this.render(rs.id, body, { back: () => this.endRandom(), refresh: () => h.refresh() }, true);
  }

  /** Random study (quiz spec 2): over all concepts, fewer rounds first, never the same concept twice in a row. */
  private nextRandom(except?: string) {
    const cs = this.data.nodes.filter((x) => x.type === "개념");
    const pool = cs.length > 1 ? cs.filter((x) => x.id !== except) : cs;
    const w = pool.map((x) => 1 / (1 + ((this.quizOf(x.id) || { rounds: 0 }).rounds || 0)) ** 2);
    let r = Math.random() * w.reduce((a, b) => a + b, 0);
    for (let i = 0; i < pool.length; i++) {
      r -= w[i];
      if (r <= 0) return pool[i].id;
    }
    return pool[pool.length - 1].id;
  }

  startRandom(except?: string, diff?: Diff) {
    const d = diff || (this.rs ? this.rs.diff : "mid");
    if (diff) this.ahead = null;
    const id = this.ahead && this.ahead.id !== except && this.ahead.diff === d ? this.ahead.id : this.nextRandom(except);
    this.rs = { diff: d, id };
    this.onRandom();
    this.showPanel();
  }

  private prefetch(id: string, diff: Diff) {
    if (!this.sample || (this.ahead && this.ahead.id === id && this.ahead.diff === diff)) return;
    const p = this.plan(id, diff);
    p.catch(() => undefined);
    this.ahead = { id, diff, p };
  }

  private async make(id: string, lvs: (number | "OX")[], status: (t: string) => void): Promise<BankQuestion[]> {
    const COUNT = lvs.length;
    const sample = this.sample;
    if (!sample) throw new StudyError("문제를 만들지 못했어요", "이 화면에서는 Claude를 부를 수 없어요");
    const n = this.byId.get(id);
    const label = n ? n.label : id;
    const prev = [...this.bank.questions, ...this.gen].filter((q) => q.concept === id).map((q) => `${q.lv} · 정답 「${q.answer}」 · ${q.q.slice(0, 60)}`);
    const RULE: Record<string, string> = {
      "1": "Lv.1 객관식 4지: 원문의 정의 · 설명(개념 이름은 ○○로 가림)을 주고 어떤 개념인지 고르게 하거나, 이 개념을 알아야 이웃 개념과 구별할 수 있는 문제. 정답이 개념 이름이 아닌 문제도 섞는다(이미 있는 문제의 정답이 개념 이름이면 이번에는 이웃 개념이 정답인 문제로).",
      "2": "Lv.2 주관식: 원문의 정의 · 설명(개념 이름은 ○○로 가림)을 주고 개념 이름을 쓰게 함. 정답 = 개념 이름 원문 표기. 원문에 다른 표기가 있으면 허용 표기.",
      "3": "Lv.3 객관식 4지: 원문 문장 하나에서 시험에 나올 만한 핵심어(요건 · 효과 · 주체 · 숫자 · 구별 기준) 하나를 ( ____ )로 빼고 고르게 함. 보기는 원문에 있는 헷갈리기 쉬운 말. 조사 · 흔한 말은 빈칸으로 쓰지 않음.",
      "4": "Lv.4 주관식: Lv.3처럼 원문 문장의 핵심어를 ( ____ )로 빼고 직접 쓰게 함. 정답 원문 표기.",
      "5": "Lv.5 주관식: 「개념」을 설명해 보라고 함. 핵심요소 = 원문에서 이 개념을 설명하는 데 꼭 들어가야 할 요소 2~6개(원문 표기).",
      OX: "OX: 원문 문장 하나를 그대로(정답 O) 또는 시험에 나올 만한 말 한 군데만 바꿔 분명히 틀리게(정답 X, 바뀐곳에 「원문 → 문제」)",
    };
    const rule = [...new Set(lvs.map(String))].map((k) => RULE[k]).join("\n");
    const order = lvs.map((lv, i) => `${i + 1}번: ${lv === "OX" ? "OX" : "Lv." + lv}`).join(", ");
    const ask = [
      `너는 손해사정이론 공부 퀴즈 출제자다. 아래 [자료]의 인쇄된 교재 내용만으로(손으로 쓴 필기 · 메모는 주관적이므로 쓰지 않는다) 문제 ${COUNT}개를 만든다. 서로 다른 내용 · 다른 문장을 다루고, 정답이 한 패턴으로 몰리지 않게(같은 정답 글자는 2개까지, 객관식 정답이 개념 이름인 문제는 절반 이하, OX는 O · X를 섞음). 자료 밖 지식은 쓰지 않는다. 용어는 자료 표기 그대로(띄어쓰기 · 괄호까지).`,
      `개념: ${label}`,
      `만들 문제 순서와 난이도: ${order}`,
      `형식:\n${rule}`,
      "용어 · 보기 · 정답은 자료 글자 그대로 쓴다. 자료에 괄호 약어가 붙어 있으면(예: 확실성 등가(CE)) 괄호까지 그대로 쓰고, 보기들 사이 표기 방식을 맞춘다. 근거쪽은 자료의 「원문 노트 이름」과 그 문장 바로 위 제목을 이어 쓴다.",
      "객관식이면 보기 4개는 모두 그럴듯해야 하고(같은 절의 이웃 개념 · 반대 개념 · 헷갈리는 요건), 정답은 하나뿐. 한 보기만 튀거나 정답만 길면 안 됨.",
      `같은 절의 다른 개념(보기 후보): ${this.neighbours(id).slice(0, 20).join(", ") || "없음"}`,
      `이미 있는 이 개념의 문제(겹치지 말 것, 같은 정답은 2개까지): ${prev.join(" / ") || "없음"}`,
      '답은 JSON 하나만(위 순서대로): {"문제들": [{"레벨": "1~5 숫자 또는 OX", "문제": "...", "보기": ["...","...","...","..."] (객관식만, 아니면 []), "정답": "정답 보기 글자 그대로 또는 주관식 정답 또는 O/X", "허용": [], "핵심요소": [] (Lv.5만), "바뀐곳": "" (OX X만), "근거쪽": "근거 문장이 있는 원문 노트 이름#그 문장 위 교재 제목(자료의 ## ~ ##### 제목 글자 그대로, 예: (2026-12-09) p23#③ 분산 및 다양화(diversification))"}, ...]}',
      "[자료] (인쇄된 교재 글만. 손으로 쓴 필기는 빼 두었다)",
      this.context(id, true),
    ].join("\n");
    const toQ = (v: unknown, k: number): BankQuestion => {
      if (!isObj(v)) throw new Error("문제 형식이 아니에요");
      const lv = lvs[k];
      const opts = strs(v["보기"]);
      const q: BankQuestion = {
        ref: `앱#A-${Date.now().toString(36)}${Math.floor(Math.random() * 46656).toString(36)}`,
        concept: id,
        lv,
        q: str(v["문제"]),
        opts,
        answer: str(v["정답"]),
        allow: strs(v["허용"]),
        keys: strs(v["핵심요소"]),
        changed: str(v["바뀐곳"]),
        src: str(v["근거쪽"]),
        lastOk: null,
        lastResult: null,
      };
      const objective = lv === 1 || lv === 3;
      if (!q.q || !q.answer) throw new Error("문제나 정답이 비었어요");
      if (objective && (opts.length !== 4 || !opts.includes(q.answer) || new Set(opts).size !== 4)) throw new Error("보기 4개 · 정답 하나가 아니에요");
      if ((lv === 3 || lv === 4) && !q.q.includes("____")) throw new Error("빈칸이 없어요");
      if (lv === 5 && q.keys.length < 2) throw new Error("핵심 요소가 모자라요");
      if (lv === "OX" && q.answer !== "O" && q.answer !== "X") throw new Error("OX 정답이 아니에요");
      return q;
    };
    let reason = "";
    for (let attempt = 0; attempt < 2; attempt++) {
      status(attempt ? "검증에서 걸린 문제를 다시 만드는 중" : `원문으로 문제 ${COUNT}개를 만드는 중(조금 걸려요)`);
      const made: BankQuestion[] = [];
      try {
        const v = await askJson(sample, ask + (reason ? `\n\n[앞 묶음이 검증에서 걸린 이유] ${reason}` : ""), { modelTier: "default", cache: false });
        const list = isObj(v) && Array.isArray(v["문제들"]) ? v["문제들"] : [];
        for (let k = 0; k < Math.min(list.length, lvs.length); k++) {
          try {
            made.push(toQ(list[k], k));
          } catch {
            // a malformed one is dropped; the rest of the batch still counts
          }
        }
      } catch (e) {
        reason = errText(e);
        continue;
      }
      if (!made.length) {
        reason = "형식에 맞는 문제가 없음";
        continue;
      }
      status(`만든 ${made.length}문제를 원문과 대조하는 중`);
      const check = await askJson(
        sample,
        [
          "너는 퀴즈 문제 검증자다. 아래 [자료]만 근거로 [문제들]을 하나씩 검사한다.",
          "통과 조건(이것만 본다): 정답이 자료와 맞음 · 객관식은 정답이 하나뿐이고 다른 보기가 자료상 틀림 · 문제에 정답 글자가 그대로 드러나지 않음 · 한 보기만 튀거나 정답만 긴 보기처럼 내용을 몰라도 맞힐 수 있는 보기가 없음 · 빈칸은 시험에 나올 핵심어 · OX X는 한 군데만 바뀌고 자료상 분명히 틀림 · Lv.5 핵심 요소가 자료의 요소.",
          "보지 않는 것(이것으로 불통과하지 않는다): 보기 순서 · 정답 위치(낼 때 섞는다) · 근거쪽 형식(나중에 따로 검증) · 자료 표기에 붙은 괄호 약어 유무(예: 「확실성 등가」와 「확실성 등가(CE)」는 같은 표기로 본다) · 묶음 안 다른 문제와 주제가 비슷한 것.",
          '답은 JSON 하나만: {"결과": [{"번호": 1, "통과": true/false, "이유": "..."}, ...]}',
          "[문제들]",
          JSON.stringify(made.map((q, i) => ({ 번호: i + 1, 레벨: q.lv, 문제: q.q, 보기: q.opts, 정답: q.answer, 허용: q.allow, 핵심요소: q.keys, 바뀐곳: q.changed }))),
          "[자료]",
          this.context(id, true),
        ].join("\n"),
        { modelTier: "default", cache: false },
      );
      const res = isObj(check) && Array.isArray(check["결과"]) ? check["결과"].filter(isObj) : [];
      const ok = made.filter((_, i) => res.some((r) => r["번호"] === i + 1 && r["통과"] === true));
      const why = res.filter((r) => r["통과"] !== true).map((r) => str(r["이유"])).filter(Boolean);
      for (const q of ok) {
        this.gen.push(q);
        if (this.db) {
          const doc = q.ref.split("#")[1];
          try {
            await this.db.collection("gen").doc(doc).set({ ...q, made: today(), from: "앱", moved: null });
          } catch {
            // kept on this screen; saved next time the store answers
          }
        }
      }
      if (ok.length) return ok;
      reason = [...new Set(why)].join(" / ") || "검증 불통과";
    }
    throw new StudyError("문제를 만들지 못했어요", reason);
  }

  /* ---------- grading ---------- */
  private async grade(q: BankQuestion, answer: string): Promise<{ score: number; memo: string }> {
    if (q.lv === 1 || q.lv === 3) return { score: answer === q.answer ? 100 : 0, memo: "" };
    if (q.lv === "OX") {
      const a = answer.trim().toUpperCase();
      return { score: a === q.answer ? 100 : 0, memo: q.answer === "X" && q.changed ? `바뀐 곳: ${q.changed}` : "" };
    }
    if ((q.lv === 2 || q.lv === 4) && [q.answer, ...q.allow].some((x) => norm(x) === norm(answer))) return { score: 100, memo: "" };
    const sample = this.sample;
    if (!sample) return { score: 0, memo: `정답은 「${q.answer}」 (Claude 채점을 쓸 수 없어 글자 비교로 채점)` };
    const how =
      q.lv === 5
        ? `핵심 요소마다 답에 그 뜻이 들어 있는지 본다. 점수 = 들어간 요소 수 ÷ 전체 × 100(반올림). 메모 = 빠진 요소(원문 표기). 핵심 요소: ${q.keys.join(" / ")}`
        : `정답 「${q.answer}」(허용: ${q.allow.join(", ") || "없음"}). 표기가 같으면 100, 뜻은 맞는데 표기가 다르면 50(메모: 원문은 「…」), 아니면 0.`;
    const v = await askJson(
      sample,
      [
        "너는 손해사정이론 퀴즈 채점자다. [자료]만 근거로 채점한다. 학생의 답은 고치지 않는다.",
        `문제: ${q.q}`,
        `학생의 답: ${answer}`,
        `채점: ${how}`,
        '답은 JSON 하나만: {"점수": 0~100, "메모": "..."}',
        "[자료]",
        this.context(q.concept, true),
      ].join("\n"),
      { modelTier: "default", cache: false },
    );
    const score = isObj(v) && typeof v["점수"] === "number" ? Math.max(0, Math.min(100, Math.round(v["점수"]))) : 0;
    return { score, memo: isObj(v) ? str(v["메모"]) : "" };
  }

  private async record(q: BankQuestion, answer: string, score: number, memo: string) {
    const t: Try = {
      date: today(),
      time: nowTime(),
      concept: q.concept,
      q: q.ref,
      lv: q.lv,
      answer,
      result: score >= 100 ? "○" : score > 0 ? "△" : "✕",
      score,
      memo,
      synced: false,
    };
    this.tries.push(t);
    if (this.db) {
      try {
        await this.db.collection("tries").doc().set({ ...t });
      } catch {
        memo += " (저장 실패: 이 화면에서만 반영)";
      }
    }
    return t;
  }

  /* ---------- the view ---------- */
  render(id: string, el: HTMLElement, ctx: StudyContext, random = false) {
    const n = this.byId.get(id);
    const label = n ? n.label : id;
    const tabs = el.createDiv({ cls: "stabs" });
    const body = el.createDiv({ cls: "sbody" });
    let mode: "quiz" | "ask" = "quiz";
    const show = () => {
      tabs.empty();
      for (const [k, t] of [["quiz", "문제 풀기"], ["ask", "물어보기"]] as const) {
        const b = tabs.createEl("button", { text: t, cls: mode === k ? "on" : "", attr: { "aria-pressed": String(mode === k) } });
        b.addEventListener("click", () => {
          mode = k;
          show();
        });
      }
      body.empty();
      if (mode === "ask") this.renderAsk(id, label, body);
      else void this.renderQuiz(id, label, body, ctx, random);
    };
    show();
  }

  private async renderQuiz(id: string, label: string, el: HTMLElement, ctx: StudyContext, random: boolean) {
    await this.ready;
    const S = this.bank.spec;
    const st = this.quizOf(id);
    // The random study panel runs on its difficulty; a concept card's own study mixes every kind.
    const again = () => {
      el.empty();
      void this.renderQuiz(id, label, el, ctx, random);
    };
    // Random study runs on the difficulty chosen with the "랜덤 공부" button; a concept's own study mixes every kind.
    const diff: Diff = random && this.rs ? this.rs.diff : "hard";
    const key = `${id}|${diff}`;
    const dname = DIFFS.find((d) => d.k === diff);
    el.createEl("p", {
      cls: "s",
      text:
        (random && dname ? `${dname.desc} · ` : "") +
        `이 개념 ${st ? st.rounds : 0}회 · ${st ? st.n : 0}문제 · 정답률 ${st && st.acc != null ? st.acc + "%" : "-"}`,
    });
    const box = el.createDiv({ cls: "qz" });
    const msg = box.createEl("p", { cls: "s load", text: "문제를 고르는 중" });
    // 2) The round: keep going, or take the one made ahead, or plan a new one.
    const kept = this.rounds.get(key);
    let R = kept && kept.i < kept.qs.length ? kept : null;
    if (!R) {
      try {
        const a = this.ahead && this.ahead.id === id && this.ahead.diff === diff ? this.ahead.p : null;
        if (a) this.ahead = null;
        R = a ? await a.catch(() => this.plan(id, diff, (t) => msg.setText(t))) : await this.plan(id, diff, (t) => msg.setText(t));
      } catch (e) {
        msg.remove();
        foldErr(box, e instanceof StudyError ? e.message : "문제를 만들지 못했어요", e instanceof StudyError ? e.detail : errText(e));
        const row = box.createDiv({ cls: "qact" });
        row.createEl("button", { cls: "next", text: "다시 시도" }).addEventListener("click", again);
        row.createEl("button", { text: "그만 풀기" }).addEventListener("click", () => ctx.back());
        return;
      }
      this.rounds.set(key, R);
    }
    msg.remove();
    const round = R;
    const cur = round.qs[round.i];
    // Make the next round ahead (6.1-2): at the `prefetchAt`-th question.
    if (round.i + 1 === S.prefetchAt) this.prefetch(random ? this.nextRandom(id) : id, diff);
    const lvText = cur.lv === "OX" ? "OX" : `Lv.${cur.lv} ${LEVELS[cur.lv]}`;
    box.createEl("p", { cls: "qq", text: `이번 회차 ${round.i + 1}/${round.qs.length} · ${lvText}${cur.ref.startsWith("앱#") ? " · 앱에서 만든 문제" : ""}` });
    box.createDiv({ cls: "qd", text: cur.q.replace(/<br>/g, "\n") });
    const finish = async (answer: string, shown: string) => {
      const slow = cur.lv === 5 || cur.lv === 2 || cur.lv === 4;
      const waiting = box.createEl("p", { cls: slow ? "s load" : "s", text: slow ? "원문으로 채점하는 중" : "" });
      const g = await this.grade(cur, answer);
      waiting.remove();
      const t = await this.record(cur, shown, g.score, g.memo);
      round.i += 1;
      ctx.refresh();
      if (random) this.onRandom();
      const fb = box.createDiv({ cls: "fb " + (t.result === "○" ? "good" : t.result === "△" ? "half" : "bad") });
      fb.createEl("b", { text: t.result === "○" ? "맞았어요" : t.result === "△" ? `일부 맞았어요 · ${t.score}점` : "틀렸어요" });
      fb.createDiv({ text: cur.lv === 5 ? `핵심 요소: ${cur.keys.join(" · ")}` : `정답: ${cur.answer}` });
      if (g.memo) fb.createDiv({ cls: "s", text: g.memo });
      if (cur.src) fb.createDiv({ cls: "cloc", text: `근거: ${clean(cur.src).replace(/^\(\d{4}-\d{2}-\d{2}\)\s*/, "")}` });
      const row = fb.createDiv({ cls: "qact" });
      const stop = () => {
        if (random) this.endRandom();
        ctx.back();
      };
      if (round.i < round.qs.length) {
        row.createEl("button", { cls: "next", text: "다음 문제 ›" }).addEventListener("click", again);
        row.createEl("button", { text: "그만 풀기" }).addEventListener("click", stop);
      } else {
        // End of a round (quiz spec 6.1-4): the same 5 again, 5 new on this concept, another concept, or stop.
        const after = this.quizOf(id);
        fb.createDiv({ cls: "s", text: `이번 회차 끝 · 이 개념 ${after ? after.rounds : 0}회 · ${after ? after.n : 0}문제` });
        row.addClass("qend");
        row.createEl("button", { text: "같은 문제 다시 풀기" }).addEventListener("click", () => {
          round.i = 0;
          if (random) this.onRandom();
          again();
        });
        row.createEl("button", { cls: random ? "" : "next", text: "이 개념 한 번 더" }).addEventListener("click", () => {
          this.rounds.delete(key);
          again();
        });
        if (random)
          row.createEl("button", { cls: "next", text: "다른 개념 ›" }).addEventListener("click", () => {
            this.rounds.delete(key);
            this.startRandom(id);
          });
        row.createEl("button", { text: "그만 풀기" }).addEventListener("click", stop);
      }
    };
    if (cur.lv === 1 || cur.lv === 3 || cur.lv === "OX") {
      const list = box.createDiv({ cls: "opts" });
      const opts = cur.lv === "OX" ? ["O", "X"] : shuffle(cur.opts);
      opts.forEach((t, i) => {
        const b = list.createEl("button", { text: cur.lv === "OX" ? t : `${i + 1}. ${t}` });
        b.addEventListener("click", () => {
          list.querySelectorAll("button").forEach((x) => (x.disabled = true));
          b.addClass(t === cur.answer ? "right" : "wrong");
          list.querySelectorAll("button").forEach((x, j) => {
            if (opts[j] === cur.answer) x.addClass("right");
          });
          void finish(t, cur.lv === "OX" ? t : `${i + 1}(${t})`);
        });
      });
      return;
    }
    const input = cur.lv === 5 ? box.createEl("textarea", { attr: { rows: "5", placeholder: "자유롭게 설명" } }) : box.createEl("input", { attr: { type: "text", placeholder: "답" } });
    const send = box.createEl("button", { cls: "qsend", text: "채점" });
    send.addEventListener("click", () => {
      const a = input.value.trim();
      if (!a) return;
      send.disabled = true;
      input.disabled = true;
      void finish(a, a);
    });
  }

  private renderAsk(id: string, label: string, el: HTMLElement) {
    el.createEl("p", { cls: "s", text: `「${label}」 노트와 원문만 근거로 답해요. 근거 없는 말은 ⚠로 표시돼요. 대화는 이 화면에서만 이어져요.` });
    const log = el.createDiv({ cls: "chat" });
    const input = el.createEl("textarea", { attr: { rows: "3", placeholder: "궁금한 것을 물어보세요" } });
    const send = el.createEl("button", { cls: "qsend", text: "보내기" });
    const msgs: Msg[] = [];
    const head = [
      "너는 손해사정이론 공부를 돕는 튜터다. 아래 [자료](개념 노트와 원문 노트)만 근거로 한국어로 짧게 답한다.",
      "규칙: 맞다 · 틀리다 · 설명마다 근거 쪽(예: p59)을 붙인다. 자료에 없는 예시 · 비유 · 일반 지식을 말할 때는 그 문장 앞에 「⚠ 근거 없는 예시 — 교재에 없음, 참고만」을 붙인다. 자료에서 확인할 수 없는 질문이면 「올린 원문에서 확인 불가」라고 한다. 용어는 자료 표기 그대로.",
      "[자료]",
      this.context(id),
      "",
      "[질문]",
    ].join("\n");
    const go = async () => {
      const text = input.value.trim();
      if (!text) return;
      await this.ready;
      if (!this.sample) {
        log.createDiv({ cls: "s", text: "이 화면에서는 Claude를 부를 수 없어요" });
        return;
      }
      input.value = "";
      send.disabled = true;
      msgs.push({ role: "user", content: text });
      log.createDiv({ cls: "me", text });
      const out = log.createDiv({ cls: "ai", text: "…" });
      const conv = msgs.map((m, i) => (i === 0 ? { role: m.role, content: head + m.content } : m));
      try {
        const r = await this.sample(conv, { onText: (p) => out.setText(p.text), cache: false });
        out.setText(r.text);
        msgs.push({ role: "assistant", content: r.text });
      } catch {
        out.setText("지금은 답을 받을 수 없어요. 잠시 뒤 다시 해 주세요.");
        msgs.pop();
      }
      send.disabled = false;
    };
    send.addEventListener("click", () => void go());
  }
}
