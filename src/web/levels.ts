// Level rules for the web app. Same rules and numbers as the vault's 도구/퀴즈/quiz.py
// (the numbers come from the vault's 도구/퀴즈/기준.md through bank.json).

export interface QuizSpec {
  window: number;
  upAvg: number;
  upMinTries: number;
  upMinDays: number;
  downAvg: number;
  downMinTries: number;
  maxLevel: number;
  reuseAfterDays: number;
}

export interface LevelTry {
  d: string;
  lv: number;
  s: number;
}

export interface LevelState {
  lv: number;
  acc: number | null;
  done: boolean;
}

const avg = (xs: LevelTry[]) => xs.reduce((a, x) => a + x.s, 0) / xs.length;

/** Replays level answers oldest first, exactly like quiz.py levels(). */
export function computeLevel(tries: LevelTry[], S: QuizSpec): LevelState {
  let lv = 1;
  let win: LevelTry[] = [];
  let done = false;
  for (const t of tries) {
    if (t.lv !== lv || done) continue;
    win.push(t);
    const last = win.slice(-S.window);
    const a = avg(last);
    const days = new Set(last.map((x) => x.d)).size;
    if (win.length >= S.upMinTries && a >= S.upAvg && days >= S.upMinDays) {
      if (lv >= S.maxLevel) done = true;
      else {
        lv += 1;
        win = [];
      }
    } else if (win.length >= S.downMinTries && a <= S.downAvg && lv > 1) {
      lv -= 1;
      win = [];
    }
  }
  const last = win.slice(-S.window);
  return { lv, acc: last.length ? Math.floor(avg(last) + 0.5) : null, done };
}
