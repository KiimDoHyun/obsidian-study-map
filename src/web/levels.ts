// Counting rules for the web app. Same rules and numbers as the vault's 도구/퀴즈/quiz.py stats()
// (the numbers come from the vault's 도구/퀴즈/기준.md through bank.json).

export interface QuizSpec {
  /** Questions in one round (one concept). */
  round: number;
  /** Start making the next round when this question of the round is shown. */
  prefetchAt: number;
  maxLevel: number;
  /** Accuracy = average score of this many latest level answers. */
  accWindow: number;
  /** Make new questions while a concept · level has fewer verified ones than this. */
  bankPerLevel: number;
  /** Make new questions when every one was asked within this many days. */
  reuseGapDays: number;
  /** Question kinds for each difficulty step (쉬움 · 중간 · 어려움). */
  modes: Record<"easy" | "mid" | "hard", (number | "OX")[]>;
}

export interface LevelTry {
  d: string;
  lv: number | string;
  s: number;
}

export interface CountState {
  n: number;
  rounds: number;
  acc: number | null;
}

/** Answers counted, rounds of `spec.round`, accuracy of the latest `spec.accWindow` (rounded like quiz.py). */
export function countTries(tries: LevelTry[], S: QuizSpec): CountState {
  const last = tries.slice(-S.accWindow);
  const acc = last.length ? Math.floor(last.reduce((a, x) => a + x.s, 0) / last.length + 0.5) : null;
  return { n: tries.length, rounds: Math.floor(tries.length / S.round), acc };
}
