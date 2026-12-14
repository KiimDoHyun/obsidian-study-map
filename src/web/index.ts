// Web build entry (npm run build:web → dist/study-map.web.js, global StudyMap):
// the map, plus the study view when the page runs as a Claude artifact.
import { mountMap } from "../map/map";
import type { MapApi, MapData, MapHooks } from "../map/types";
import { Study, type Bank } from "./study";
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
    toolbar: trigger && claude
      ? (el) =>
          mountSync(el, {
            trigger,
            pending: () => study.pending(),
            db: claude.use("db").then((d) => (d || null) as StatusDb | null, () => null),
            mcp: claude.use("mcp").then((m) => (m || null) as Mcp | null, () => null),
          })
      : undefined,
    quizOf: (id) => study.quizOf(id),
    study: { render: (id, el, ctx) => study.render(id, el, ctx) },
  });
  study.setOnChange(() => api.refresh());
  return api;
}
