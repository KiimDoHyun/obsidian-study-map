// Web build entry (npm run build:web → dist/study-map.web.js, global StudyMap):
// the map, plus the study view when the page runs as a Claude artifact.
import { mountMap } from "../map/map";
import type { MapApi, MapData, MapHooks } from "../map/types";
import { DIFFS, Study, type Bank } from "./study";
import { mountSync, type Mcp, type StatusDb } from "./sync";

export { mountMap };

type WithClaude = { claude?: { use: (name: string) => Promise<unknown> } };

/** Map + study (practice questions, grading and "ask" by Claude, answers kept in the artifact's store). */
export function mountStudyMap(root: HTMLElement, data: MapData, bank: Bank | null, hooks: MapHooks = {}): MapApi {
  if (!bank) return mountMap(root, data, hooks);
  const claude = (root.win as unknown as WithClaude).claude;
  const study = new Study(data, bank, claude);
  const trigger = bank.app && bank.app.syncTrigger;
  const api = mountMap(root, data, {
    ...hooks,
    toolbar: claude
      ? (el) => {
          // "랜덤 문제 풀기" (quiz spec 6.1): a concept from all, fewer rounds first, opened on its study view.
          // The difficulty is chosen here, once for the whole random study; while one runs, the button resumes it.
          const wrap = el.createDiv({ cls: "rndwrap" });
          const btn = wrap.createEl("button", { cls: "rndbtn", attr: { "aria-expanded": "false" } });
          const menu = wrap.createDiv({ cls: "rndmenu" });
          menu.hidden = true;
          const close = () => {
            menu.hidden = true;
            btn.setAttribute("aria-expanded", "false");
          };
          const label = () => {
            const r = study.randomState();
            const d = r && DIFFS.find((x) => x.k === r.diff);
            btn.setText(r && d ? `▶ 이어하기 · ${d.name} ${Math.min(r.i + 1, r.n)}/${r.n}` : "▶ 랜덤 문제 풀기");
            btn.classList.toggle("on", !!r);
          };
          const fill = () => {
            menu.empty();
            const r = study.randomState();
            if (r) {
              const go = menu.createEl("button", { cls: "rndgo" });
              go.createEl("b", { text: "이어하기" });
              go.createSpan({ text: r.label });
              go.addEventListener("click", () => {
                close();
                study.resumeRandom();
              });
              const end = menu.createEl("button");
              end.createEl("b", { text: "끝내기" });
              end.createSpan({ text: "푼 기록은 저장돼 있어요" });
              end.addEventListener("click", () => {
                close();
                study.endRandom();
              });
            }
            menu.createDiv({ cls: "rndtitle", text: r ? "새로 시작 · 난이도" : "난이도를 고르면 시작해요" });
            for (const d of DIFFS) {
              const b = menu.createEl("button");
              b.createEl("b", { text: d.name });
              b.createSpan({ text: d.desc });
              b.addEventListener("click", () => {
                close();
                study.startRandom(undefined, d.k);
              });
            }
          };
          study.setOnRandom(label);
          label();
          btn.addEventListener("click", () => {
            if (menu.hidden) fill();
            menu.hidden = !menu.hidden;
            btn.setAttribute("aria-expanded", String(!menu.hidden));
          });
          el.doc.addEventListener("click", (e) => {
            if (!menu.hidden && !wrap.contains(e.target as Node)) close();
          });
          if (trigger)
            mountSync(el.createDiv(), {
              trigger,
              pending: () => study.pending(),
              db: claude.use("db").then((d) => (d || null) as StatusDb | null, () => null),
              mcp: claude.use("mcp").then((m) => (m || null) as Mcp | null, () => null),
            });
        }
      : undefined,
    quizOf: (id) => study.quizOf(id),
    study: { render: (id, el, ctx) => study.render(id, el, ctx) },
  });
  study.setOnChange(() => api.refresh());
  study.setHost({
    stage: root.querySelector<HTMLElement>("#stage") || root,
    focus: (id, card) => api.focusConcept(id, card),
    refresh: () => api.refresh(),
  });
  return api;
}
