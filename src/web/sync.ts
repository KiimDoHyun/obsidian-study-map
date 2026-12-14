// "볼트에 저장" in the web app header: runs the vault's scheduled task (Claude Code Remote fire_trigger), which
// moves the app's answers into the vault and pushes to main. Progress comes from the store document status/sync
// that the task writes, or else from the task's last run. Rules: the vault's 도구/퀴즈/기준.md 6.3.

interface Snap {
  exists: boolean;
  data: () => Record<string, unknown> | undefined;
}
export interface StatusDb {
  doc: (path: string) => { onSnapshot: (next: (s: Snap) => void, err?: (e: unknown) => void) => () => void };
}
interface McpResult {
  payload?: unknown;
}
export interface Mcp {
  callTool: (server: string, tool: string, input?: unknown, opts?: { cache?: false }) => Promise<McpResult>;
}
type McpError = { code?: string; message?: string };

const SERVER = "Claude Code Remote";
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const hhmm = (iso: string) => {
  const d = new Date(iso);
  return isNaN(d.getTime()) ? "" : `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};

/** A small "save" icon: a sheet with a folded corner and a down arrow, drawn in the text colour. */
function saveIcon(doc: Document): SVGSVGElement {
  const NS = "http://www.w3.org/2000/svg";
  const svg = doc.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("width", "14");
  svg.setAttribute("height", "14");
  svg.setAttribute("aria-hidden", "true");
  for (const d of ["M4 1.5h5.5L13 5v9.5H4z", "M9.5 1.5V5H13", "M8.5 7.5v5M6.5 10.5l2 2 2-2"]) {
    const p = doc.createElementNS(NS, "path");
    p.setAttribute("d", d);
    p.setAttribute("fill", "none");
    p.setAttribute("stroke", "currentColor");
    p.setAttribute("stroke-width", "1.4");
    p.setAttribute("stroke-linejoin", "round");
    p.setAttribute("stroke-linecap", "round");
    svg.appendChild(p);
  }
  return svg;
}

/** The steps the save task reports (sync-app skill, step 0), in order. */
const STEPS = ["앱 기록 읽기", "볼트에 쓰기", "문제 검증", "커밋", "지도 데이터 갱신", "앱 갱신", "옮김 표시"];

/** "저장 중 2/7 · 볼트에 쓰기" for a known step; just "저장 중(몇 분 걸려요)" before the first step is reported. */
function runningText(step: string): string {
  const i = STEPS.indexOf(step);
  if (i >= 0) return `저장 중 ${i + 1}/${STEPS.length} · ${step}`;
  return step ? `저장 중 · ${step}` : "저장 중(몇 분 걸려요)";
}

export function mountSync(
  el: HTMLElement,
  opts: { trigger: string; pending: () => number; db: Promise<StatusDb | null>; mcp: Promise<Mcp | null> },
) {
  el.addClass("sync");
  // Buttons on one line, the last save time on the line under them.
  const btns = el.createDiv({ cls: "syncbtns" });
  const btn = btns.createEl("button", { cls: "savebtn", attr: { "aria-label": "볼트에 저장" } });
  btn.appendChild(saveIcon(el.doc));
  const label = btn.createSpan({ text: "저장" });
  // Reload the whole page: the map, the question bank and the save state come back fresh.
  btns.createEl("button", { cls: "rldbtn", text: "↻ 새로고침" }).addEventListener("click", () => el.win.location.reload());
  const info = el.createDiv({ cls: "syncinfo" });
  let state = "";
  let firedAt = 0;
  const show = () => {
    const n = opts.pending();
    label.setText(n ? `저장 ${n}` : "저장");
    btn.disabled = state === "running" || state === "firing";
  };
  /** One short line; a failure's reason folds under it ("저장 실패 ⌄"). */
  const setInfo = (t: string, cls = "", detail = "") => {
    info.empty();
    info.className = "syncinfo" + (cls ? " " + cls : "");
    if (!detail) {
      info.setText(t);
      return;
    }
    const d = info.createEl("details", { cls: "errd" });
    d.createEl("summary", { text: t });
    d.createDiv({ cls: "s", text: detail });
  };
  show();
  el.win.setInterval(show, 4000);

  void opts.db.then((db) => {
    if (!db) return;
    db.doc("status/sync").onSnapshot(
      (s) => {
        const d = s.exists ? s.data() : undefined;
        if (!d) return;
        const st = typeof d.state === "string" ? d.state : "";
        const at = typeof d.at === "string" ? d.at : "";
        const step = typeof d.step === "string" ? d.step : "";
        const msg = typeof d.message === "string" ? d.message : "";
        if (firedAt && new Date(at).getTime() < firedAt - 60000) return; // an older run than the one just started
        state = st;
        if (st === "running") setInfo(runningText(step), "run");
        else if (st === "done") setInfo(`저장됨 ${hhmm(at)}`, "ok");
        else if (st === "nothing") setInfo(`옮길 기록 없음 ${hhmm(at)}`);
        else if (st === "failed") setInfo("저장 실패", "bad", msg || "이유 모름");
        show();
      },
      () => undefined,
    );
  });

  const lastRun = async (mcp: Mcp) => {
    const r = await mcp.callTool(SERVER, "list_triggers", {}, { cache: false });
    const p = r.payload;
    const list = isObj(p) && Array.isArray(p.data) ? p.data : [];
    const t = list.find((x): x is Record<string, unknown> => isObj(x) && x.id === opts.trigger);
    return t && isObj(t.last_run) ? t.last_run : null;
  };

  btn.addEventListener("click", () => {
    void (async () => {
      const mcp = await opts.mcp;
      if (!mcp) {
        setInfo("저장할 수 없어요", "bad", "이 화면에서는 저장을 실행할 수 없어요. 채팅에서 「앱 기록 가져오기」라고 하면 돼요.");
        return;
      }
      state = "firing";
      firedAt = Date.now();
      show();
      setInfo("저장 중(몇 분 걸려요)", "run");
      try {
        await mcp.callTool(SERVER, "fire_trigger", { trigger_id: opts.trigger }, { cache: false });
        state = "running";
        setInfo("저장 중(몇 분 걸려요)", "run");
      } catch (e) {
        state = "";
        const err = e as McpError;
        if (err.code === "approval_required") setInfo("실행 승인이 필요해요 · 다시 눌러 승인해 주세요", "bad");
        else
          setInfo(
            "저장을 시작하지 못했어요",
            "bad",
            err.code === "server_not_connected" || err.code === "not_in_manifest"
              ? "저장 실행 권한이 없어요. 채팅에서 「앱 기록 가져오기」라고 하면 돼요."
              : [err.code, err.message].filter(Boolean).join(": ") || "알 수 없는 오류",
          );
        show();
        return;
      }
      show();
      // Fallback when the task can't write status/sync: watch the task's last run for a while.
      const started = Date.now();
      const poll = async () => {
        if (state !== "running" || Date.now() - started > 15 * 60000) return;
        try {
          const run = await lastRun(mcp);
          const st = run && typeof run.status === "string" ? run.status : "";
          const fin = run && typeof run.finished_at === "string" ? run.finished_at : "";
          if (fin && new Date(fin).getTime() > firedAt && state === "running") {
            state = st === "SUCCEEDED" ? "done" : "failed";
            if (st === "SUCCEEDED") setInfo(`저장됨 ${hhmm(fin)}`, "ok");
            else setInfo("저장 실패", "bad", `저장 작업 상태: ${st || "알 수 없음"}`);
            show();
            return;
          }
        } catch {
          // keep waiting; status/sync may still arrive
        }
        el.win.setTimeout(() => void poll(), 30000);
      };
      el.win.setTimeout(() => void poll(), 30000);
    })();
  });
}
