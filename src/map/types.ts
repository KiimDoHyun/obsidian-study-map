// Shapes of the map data file (built by the vault's build_graph.py) and of the map's hooks.

export interface OutlineItem { d: number; label: string; text: string }
export interface OutlineSection { h: string; lv?: number; items: OutlineItem[] }

export interface GraphNode {
  id: string;
  type: string;
  label: string;
  path?: string;
  page?: string;
  abstract?: string;
  /** Other spellings of a concept (its note's frontmatter `aliases`). */
  aliases?: string[];
  outline?: OutlineSection[];
  table?: string;
  exam?: number;
  isItem?: boolean;
  date?: string;
  text?: string;
  q?: string;
  answer?: string;
  book?: string | boolean;
  /** Quiz results for a concept, computed by the vault from its answer log. */
  quiz?: QuizResult;
}

export interface QuizResult {
  /** Level (difficulty) answers counted. */
  n: number;
  /** Rounds: one round = 5 answers on this concept. */
  rounds: number;
  /** Average score of the latest answers (any difficulty), null if none. */
  acc: number | null;
  recent: { d: string; lv: number | string; s: number }[];
  /** Every level answer (date, difficulty, score), oldest first; used by the web app to recount. */
  hist?: { d: string; lv: number | string; s: number }[];
  /** Number of wrong or partly wrong answers in the log. */
  wrong: number;
  gichul: { n: number; ok: number };
  /** True/false questions, counted apart from the difficulty questions. */
  ox?: { n: number; ok: number };
}

export interface GraphEdge { s: string; t: string; k: string }

export interface TocItem { no: number; name: string }
export interface TocSection { name: string; page: string; items: TocItem[] }
export interface TocChapter { name: string; page: string; secs: TocSection[] }
export interface TocPart { part: string; chapters: TocChapter[] }

export interface Branch {
  id: string;
  no: string;
  q: string;
  src?: string[][];
  also?: string[];
  gap?: string;
  kids?: Branch[];
}

export interface Skeleton { root?: string; 갈래?: Branch[] }

export interface MapData {
  nodes: GraphNode[];
  edges: GraphEdge[];
  toc: TocPart[];
  skeleton: Skeleton;
}

/** What the host (Obsidian plugin or the vault's web page) provides. */
export interface MapHooks {
  /** Node key to open first. */
  startKey?: string;
  /** Called whenever the focused node changes. */
  onFocus?: (key: string) => void;
  /** Small per-user settings (none used today; kept for hosts). */
  load?: (key: string) => string | null;
  save?: (key: string, value: string) => void;
  /** Obsidian only: draw a vault note inside the card. */
  renderNote?: (id: string, el: HTMLElement) => Promise<void>;
  /** Obsidian only: draw this concept's wrong answers from the quiz answer log. */
  renderWrong?: (id: string, el: HTMLElement) => Promise<void>;
  /** Obsidian only: open a vault note. */
  openNote?: (id: string) => Promise<void>;
  /** Live quiz results for a concept (the web app's own answers on top of the data file). */
  quizOf?: (id: string) => QuizResult | undefined;
  /** Web app only: extra controls in the header's second row (e.g. "save to vault" with its progress). */
  toolbar?: (el: HTMLElement) => void;
  /** Web app only: a "study" view inside the concept card (practice questions, ask Claude). */
  study?: { render: (conceptId: string, el: HTMLElement, ctx: StudyContext) => void };
}

export interface StudyContext {
  /** Back to the concept card. */
  back: () => void;
  /** Redraw colors, progress and the card after results changed. */
  refresh: () => void;
}

export interface MapState {
  focus: string | null;
  kind: string | null;
  card: boolean;
  cardView: string;
  crumbs: string[];
  filter: string | null;
  k: number;
}

/** Returned by mountMap: read-only probes for the review scripts, plus navigation and cleanup. */
export interface MapApi {
  ready: boolean;
  state: () => MapState;
  pos: (key: string) => { x: number; y: number; wx: number; wy: number } | null;
  keys: () => { key: string; kind: string; name: string; id: string | null; up: string | null; d: number }[];
  branches: () => string[];
  go: (key: string) => void;
  /** Web app: fly to a concept; with card, open its card (on a view), without, only show it on the map. */
  focusConcept: (conceptId: string, card?: "main" | "study" | null) => void;
  /** Redraw after quiz results changed. */
  refresh: () => void;
  destroy: () => void;
}
