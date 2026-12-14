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
          // "랜덤 공부" (quiz spec 6.1): a concept from all, fewer rounds first, opened on its study view.
          // The difficulty is chosen here, once for the whole random study.
          const wrap = el.createDiv({ cls: "rndwrap" });
          const btn = wrap.createEl("button", { cls: "rndbtn", text: "▶ 랜덤 공부", attr: { "aria-expanded": "false" } });
          const menu = wrap.createDiv({ cls: "rndmenu" });
          menu.hidden = true;
          menu.createDiv({ cls: "rndtitle", text: "난이도를 고르면 시작해요" });
          for (const d of DIFFS) {
            const b = menu.createEl("button");
            b.createEl("b", { text: d.name });
            b.createSpan({ text: d.desc });
            b.addEventListener("click", () => {
              menu.hidden = true;
              btn.setAttribute("aria-expanded", "false");
              study.startRandom(undefined, d.k);
            });
          }
          btn.addEventListener("click", () => {
            const open = menu.hidden;
            menu.hidden = !open;
            btn.setAttribute("aria-expanded", String(open));
          });
          el.doc.addEventListener("click", (e) => {
            if (!menu.hidden && !wrap.contains(e.target as Node)) {
              menu.hidden = true;
              btn.setAttribute("aria-expanded", "false");
            }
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
  study.setOpen((id) => api.openStudy(id));
  return api;
}
