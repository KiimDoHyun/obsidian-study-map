// Web build entry (npm run build:web → dist/study-map.web.js, global StudyMap):
// the map, plus the study view when the page runs as a Claude artifact.
import { mountMap } from "../map/map";
import type { MapApi, MapData, MapHooks } from "../map/types";
import { Study, type Bank } from "./study";

export { mountMap };

type WithClaude = { claude?: { use: (name: string) => Promise<unknown> } };

/** Map + study (practice questions, grading and "ask" by Claude, answers kept in the artifact's store). */
export function mountStudyMap(root: HTMLElement, data: MapData, bank: Bank | null, hooks: MapHooks = {}): MapApi {
  if (!bank) return mountMap(root, data, hooks);
  const study = new Study(data, bank, (root.win as unknown as WithClaude).claude);
  const api = mountMap(root, data, {
    ...hooks,
    quizOf: (id) => study.quizOf(id),
    study: { render: (id, el, ctx) => study.render(id, el, ctx) },
  });
  study.setOnChange(() => api.refresh());
  return api;
}
