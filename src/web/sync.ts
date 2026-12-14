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

export function mountSync(
  el: HTMLElement,
  opts: { trigger: string; pending: () => number; db: Promise<StatusDb | null>; mcp: Promise<Mcp | null> },
) {
  el.addClass("sync");
  const btn = el.createEl("button", { cls: "savebtn", text: "볼트에 저장" });
  const info = el.createSpan({ cls: "syncinfo" });
  // Reload the whole page: the map, the question bank and the save state come back fresh.
  el.createEl("button", { cls: "rldbtn", text: "↻ 새로고침", attr: { "aria-label": "새로고침" } }).addEventListener("click", () =>
    el.win.location.reload(),
  );
  let state = "";
  let firedAt = 0;
  const show = () => {
    const n = opts.pending();
    btn.setText(n ? `볼트에 저장 ${n}` : "볼트에 저장");
    btn.disabled = state === "running" || state === "firing";
  };
  const setInfo = (t: string, cls = "") => {
    info.setText(t);
    info.className = "syncinfo" + (cls ? " " + cls : "");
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
        if (st === "running") setInfo(`저장 중 · ${step}`, "run");
        else if (st === "done") setInfo(`저장됨 ${hhmm(at)} · 새로고침하면 최신`, "ok");
        else if (st === "nothing") setInfo(`옮길 기록 없음 ${hhmm(at)}`);
        else if (st === "failed") setInfo(`저장 실패: ${msg || "이유 모름"}`, "bad");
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
        setInfo("이 화면에서는 저장을 실행할 수 없어요 · 채팅에서 「앱 기록 가져오기」", "bad");
        return;
      }
      state = "firing";
      firedAt = Date.now();
      show();
      setInfo("저장 시작하는 중…", "run");
      try {
        await mcp.callTool(SERVER, "fire_trigger", { trigger_id: opts.trigger }, { cache: false });
        state = "running";
        setInfo("저장 중 · 시작 (몇 분 걸려요)", "run");
      } catch (e) {
        state = "";
        const err = e as McpError;
        setInfo(
          err.code === "server_not_connected" || err.code === "not_in_manifest"
            ? "저장 실행 권한이 없어요 · 채팅에서 「앱 기록 가져오기」"
            : err.code === "approval_required"
              ? "실행 승인이 필요해요 · 다시 눌러 승인해 주세요"
              : `저장을 시작하지 못했어요 (${err.code || "오류"})`,
          "bad",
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
            setInfo(st === "SUCCEEDED" ? `저장 끝 ${hhmm(fin)} · 새로고침하면 최신` : `저장 실패 (${st || "알 수 없음"})`, st === "SUCCEEDED" ? "ok" : "bad");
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
