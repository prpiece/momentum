import { format } from "date-fns";
import { Pause, Play, SkipForward, Square, Trash2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { BarChart } from "../../components/ui/BarChart";
import { NumField } from "../../components/ui/NumField";
import { TaskCheckbox } from "../../components/ui/TaskCheckbox";
import { formatMinutes, formatTime, fromLocalDate, todayLocal } from "../../domain/dates";
import { DEFAULT_POMODORO, elapsedMs, formatClock, phaseMs, remainingMs, type FocusMode, type FocusPick, type Phase } from "../../domain/focus";
import { focusPerDay, perWeek, secondsOn, sessionParts } from "../../domain/stats";
import { useData } from "../../stores/data";
import { deleteSession, pauseFocus, resumeFocus, selectFocusTask, skipPhase, startFocus, stopFocus, useFocus } from "../../stores/focus";
import { useSettings } from "../../stores/settings";
import { addProgressSection } from "../progress/ProgressView";
import { toggleDone } from "../tasks/actions";
import { useDerived } from "../tasks/selectors";
import { useSync } from "../../lib/sync/engine";
import { FocusingNow, ShareFocusToggle } from "../friends/FocusTogether";
import { AddSession } from "./AddSession";
import { TaskPicker } from "./TaskPicker";

export function focusPhaseLabel(next: Phase | "done"): string {
  if (next === "done") return "Session done. Well played!";
  if (next === "focus") return "Break's over. Time to focus.";
  return next === "long" ? "Great session! Take a long break." : "Nice work! Take a short break.";
}

const PHASE_NAME: Record<Phase, string> = { focus: "Focus", short: "Short break", long: "Long break" };

/** Re-render every `ms` while `active`. */
export function useNow(active: boolean, ms = 1000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(id);
  }, [active, ms]);
  return active ? now : Date.now();
}

addProgressSection({
  id: "focus",
  render: () => <FocusStats />,
});

function FocusStats() {
  const sessions = useFocus((s) => s.sessions);
  const ws = useSettings((s) => s.settings.weekStart);
  const today = todayLocal();
  const days = useMemo(() => focusPerDay(Object.values(sessions), today, 14).map((b) => ({ ...b, value: Math.round(b.value) })), [sessions, today]);
  const week = useMemo(() => {
    const map = new Map(focusPerDay(Object.values(sessions), today, 21).map((b) => [b.start, b.value]));
    return Math.round(perWeek((d) => map.get(d) ?? 0, today, 1, ws)[0]?.value ?? 0);
  }, [sessions, today, ws]);
  if (!Object.keys(sessions).length) return null;
  return (
    <section className="card mt-6">
      <div className="card-h">
        <h3>Focus time · last 14 days</h3>
        <span className="text-[length:var(--fs-sm)] tabular-nums text-muted">this week {formatMinutes(week)}</span>
      </div>
      <BarChart
        title="Focus minutes per day, last 14 days"
        data={days}
        format={(v) => `${v}m`}
        label={(b) => format(fromLocalDate(b.start), "EEE, MMM d")}
        tick={(b, i) => (i % 2 === 1 ? "" : format(fromLocalDate(b.start), "d MMM"))}
        color="var(--accent)"
      />
    </section>
  );
}

export function FocusView() {
  const t = useFocus((s) => s.timer);
  const sessions = useFocus((s) => s.sessions);
  const cfg = useSettings((s) => s.settings.pomodoro);
  const fmt = useSettings((s) => s.settings.timeFormat);
  const me = useSync((s) => s.account);
  const update = useSettings((s) => s.update);
  const tasks = useData((s) => s.tasks);
  const lists = useData((s) => s.lists);
  const [mode, setMode] = useState<FocusMode>("pomodoro");
  const pick = useFocus((s) => s.pick);
  const now = useNow(t.status === "running");

  const live = t.status === "running" || t.status === "paused";
  const remaining = remainingMs(t, now, cfg);
  const elapsed = elapsedMs(t, now);
  const total = live && t.mode === "pomodoro" ? phaseMs(t.phase, cfg) : 0;
  const clock = t.status === "done" ? `${Math.round(t.focusMs / 60_000)}m` : t.status === "idle" ? (mode === "pomodoro" ? formatClock(cfg.focusMin * 60_000) : "00:00") : formatClock(remaining ?? elapsed);
  const today = todayLocal();
  const todays = useMemo(
    () =>
      Object.values(sessions)
        .filter((s) => sessionParts(s).some((p) => p.day === today))
        .sort((a, b) => b.startAt.localeCompare(a.startAt)),
    [sessions, today],
  );
  const todayMin = useMemo(() => Math.round(secondsOn(todays, today) / 60), [todays, today]);
  const boundPick: FocusPick = t.status === "idle" || t.status === "done" ? pick : { taskId: t.taskId, subIds: t.subIds };
  const list = boundPick.taskId ? lists[tasks[boundPick.taskId]?.listId ?? ""] : undefined;
  const phase = live ? (t.mode === "stopwatch" ? "Stopwatch" : t.phase === "focus" ? `Session ${t.round}${t.cycles.kind === "finite" ? ` of ${t.cycles.count}` : ""}` : PHASE_NAME[t.phase]) : t.status === "done" ? "Session done" : "";
  const chip = [list?.name, phase].filter(Boolean).join(" · ");
  const sub =
    t.status === "idle"
      ? mode === "pomodoro"
        ? "of focus time"
        : "Stopwatch"
      : t.status === "done"
        ? "focused"
        : t.mode === "stopwatch"
          ? t.status === "paused"
            ? "Paused"
            : "Counting up"
          : `of ${formatClock(total)} · ${t.status === "paused" ? "paused" : `ends ${formatTime(new Date(now + (remaining ?? 0)), fmt)}`}`;
  // The ring shows time left, so it drains as the phase runs; idle pomodoro shows it full, stopwatch has none.
  const left = total ? (remaining ?? 0) / total : t.status === "idle" && mode === "pomodoro" ? 1 : 0;

  return (
    // Narrow windows stack the timer above the side column and scroll; nothing may shrink under the ring.
    <div className="flex h-full min-h-0 flex-col gap-7 overflow-y-auto px-[var(--gutter)] pb-6 pt-2 lg:flex-row">
      <section className="flex min-w-0 flex-1 flex-col gap-[18px]">
        <div className="flex flex-col items-center gap-4 rounded-panel border border-border px-6 pb-6 pt-7">
          {t.status === "idle" && (
            <div role="radiogroup" aria-label="Timer mode" className="seg">
              {(["pomodoro", "stopwatch"] as const).map((m) => (
                <button key={m} type="button" role="radio" aria-checked={mode === m} onClick={() => setMode(m)} className={`seg-item capitalize ${mode === m ? "is-on" : ""}`}>
                  {m}
                </button>
              ))}
            </div>
          )}
          {chip && <span className="chip inline-flex items-center gap-1.5">
            {list && <span aria-hidden className="size-[7px] rounded-[2px]" style={{ background: list.color ?? "var(--muted)" }} />}
            {chip}
          </span>}
          <TaskPicker value={boundPick} onChange={(p) => selectFocusTask(p.taskId, p.subIds)} />

          <div className="relative size-[248px]" role="timer" aria-live="off">
            <svg viewBox="0 0 248 248" className="block size-full -rotate-90" aria-hidden>
              <circle cx="124" cy="124" r="114" fill="none" stroke="var(--bg)" strokeWidth="8" />
              <circle cx="124" cy="124" r="114" fill="none" stroke={live && t.phase !== "focus" ? "var(--success)" : "var(--fg)"} strokeWidth="8" strokeLinecap="round" strokeDasharray={RING} strokeDashoffset={RING * (1 - left)} className={left ? "" : "invisible"} />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-1">
              <span className="t-timer">{clock}</span>
              <span className="text-[length:var(--fs-xs)] text-muted">{sub}</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2">
            {t.status === "done" ? (
              <>
                <button type="button" onClick={() => startFocus("pomodoro", pick.taskId, pick.subIds)} className="btn btn-primary btn-lg">
                  <Play size={16} strokeWidth={2} /> Start again
                </button>
                <button type="button" onClick={stopFocus} className="btn btn-secondary btn-lg">
                  Close
                </button>
              </>
            ) : t.status === "idle" ? (
              <button type="button" onClick={() => startFocus(mode, pick.taskId, pick.subIds)} className="btn btn-primary btn-lg px-8">
                <Play size={16} strokeWidth={2} /> Start
              </button>
            ) : (
              <>
                {t.status === "running" ? (
                  <button type="button" onClick={pauseFocus} className="btn btn-primary btn-lg">
                    <Pause size={16} strokeWidth={2} /> Pause
                  </button>
                ) : (
                  <button type="button" onClick={resumeFocus} className="btn btn-primary btn-lg">
                    <Play size={16} strokeWidth={2} /> Resume
                  </button>
                )}
                <button type="button" onClick={stopFocus} className="btn btn-secondary btn-lg">
                  <Square size={14} strokeWidth={2} /> {t.mode === "pomodoro" ? "Done early" : "Stop"}
                </button>
                {t.mode === "pomodoro" && (
                  <button type="button" onClick={skipPhase} className="btn btn-ghost btn-lg text-fg-2">
                    <SkipForward size={16} strokeWidth={1.75} /> Skip
                  </button>
                )}
              </>
            )}
          </div>

          {t.status === "idle" && mode === "pomodoro" && (
            <div className="grid w-full max-w-xs grid-cols-[1fr_auto_auto] items-center gap-x-3 gap-y-2 rounded-card border border-border px-3.5 py-3 text-[length:var(--fs-sm)]">
              {(
                [
                  ["focusMin", "Focus", 1, 180],
                  ["shortMin", "Short break", 1, 60],
                  ["longMin", "Long break", 1, 90],
                  ["longEvery", "Long break every", 2, 12],
                ] as const
              ).map(([k, label, lo, hi]) => (
                <label key={k} className="contents">
                  <span className="text-fg-2">{label}</span>
                  <NumField label={label} lo={lo} hi={hi} def={DEFAULT_POMODORO[k]} value={cfg[k]} onCommit={(n) => update({ pomodoro: { ...cfg, [k]: n } })} />
                  <span className="text-muted">{k === "longEvery" ? "rounds" : "min"}</span>
                </label>
              ))}
              <span className="text-fg-2">Cycles</span>
              {/* Same columns as the rows above: the count under theirs, the repeat toggle under their unit. */}
              {cfg.cycles.kind === "finite" ? <NumField label="Number of cycles" lo={1} hi={24} def={4} value={cfg.cycles.count} onCommit={(n) => update({ pomodoro: { ...cfg, cycles: { kind: "finite", count: n } } })} /> : <span />}
                <button
                  type="button"
                  role="switch"
                  aria-checked={cfg.cycles.kind === "infinite"}
                  aria-label="Repeat until stopped"
                  onClick={() => update({ pomodoro: { ...cfg, cycles: cfg.cycles.kind === "infinite" ? { kind: "finite", count: 4 } : { kind: "infinite" } } })}
                  className={`btn btn-sm text-[length:var(--fs-base)] ${cfg.cycles.kind === "infinite" ? "border-accent-text bg-accent-soft text-fg" : "btn-secondary"}`}
                >
                  ∞
                </button>
            </div>
          )}
          {t.status === "done" && (
            <p className="text-[length:var(--fs-sm)] text-fg-2">
              {t.cycles} cycle{t.cycles === 1 ? "" : "s"} completed · {Math.round(t.focusMs / 60_000)} min focused
            </p>
          )}
        </div>
        {boundPick.taskId && <Steps parentId={boundPick.taskId} only={boundPick.subIds} />}
      </section>

      <aside className="flex shrink-0 flex-col gap-3 lg:w-[292px]" aria-label="Focus together and today's sessions">
        {me ? <FocusingNow /> : <p className="text-[length:var(--fs-sm)] text-muted">Sign in to focus with friends.</p>}
        <div className="mt-1.5 flex flex-col overflow-hidden rounded-card border border-border empty:hidden">
          <ShareFocusToggle />
        </div>
        <div className="flex flex-col gap-1">
          <h2 className="text-[length:var(--fs-base)] font-semibold">Today's sessions</h2>
          <ul className="-mx-1 space-y-0.5">
            {todays.map((s) => (
              <li key={s.id} className="group flex min-h-10 items-center gap-2.5 rounded-control px-1 text-[length:var(--fs-sm)] hover:bg-surface-2">
                <span className="flex min-w-0 flex-1 flex-col">
                  <b className="truncate font-medium">{(s.taskId && tasks[s.taskId]?.title) || "Focus"}</b>
                  <span className="text-[length:var(--fs-xs)] tabular-nums text-muted">{formatTime(new Date(s.startAt), fmt)}</span>
                </span>
                <span className="font-medium tabular-nums">{Math.round(s.seconds / 60)}m</span>
                <button type="button" aria-label="Delete session" onClick={() => deleteSession(s.id)} className="btn btn-ghost btn-sm icon-btn text-muted opacity-0 max-[719px]:opacity-100 hover:text-danger focus-visible:opacity-100 group-hover:opacity-100">
                  <Trash2 size={14} strokeWidth={1.75} />
                </button>
              </li>
            ))}
            {!todays.length && <li className="px-1 py-2 text-[length:var(--fs-sm)] text-muted">Finished focus sessions show up here.</li>}
          </ul>
          <AddSession />
        </div>
        <div className="mt-auto grid grid-cols-2 overflow-hidden rounded-card border border-border">
          <div className="px-3.5 py-3">
            <div className="text-[length:var(--fs-xs)] text-muted">Focus today</div>
            <div className="t-stat text-[length:var(--fs-lg)] tabular-nums">{formatMinutes(todayMin)}</div>
          </div>
          <div className="border-l border-border px-3.5 py-3">
            <div className="text-[length:var(--fs-xs)] text-muted">Sessions</div>
            <div className="t-stat text-[length:var(--fs-lg)] tabular-nums">{todays.length}</div>
          </div>
        </div>
      </aside>
    </div>
  );
}

const RING = 2 * Math.PI * 114;

/** The focused task's subtasks, checked off without leaving the timer (D58). */
function Steps({ parentId, only }: { parentId: string; only: string[] }) {
  const kids = useDerived().childrenOf(parentId).filter((k) => !only.length || only.includes(k.task.id));
  if (!kids.length) return null;
  const done = kids.filter((k) => k.task.status !== "open").length;
  return (
    <div className="flex flex-col overflow-hidden rounded-card border border-border">
      <div className="flex justify-between px-3.5 py-3 text-[length:var(--fs-base)]">
        <h2 className="font-semibold">This session</h2>
        <span className="tabular-nums text-muted">
          {done} of {kids.length}
        </span>
      </div>
      <ul aria-label="Subtasks">
        {kids.map(({ task: k, key }) => (
          <li key={k.id} className="flex items-center gap-2.5 border-t border-border px-3.5 py-2.5 text-[length:var(--fs-base)]">
            <TaskCheckbox status={k.status} priority={k.priority} onToggle={() => toggleDone(k.id, key)} label={`Complete ${k.title}`} size={18} />
            <span className={`min-w-0 flex-1 truncate ${k.status !== "open" ? "text-muted line-through" : ""}`}>{k.title || "Untitled"}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Live remaining time for the sidebar while a timer runs. */
export function FocusBadge() {
  const t = useFocus((s) => s.timer);
  const cfg = useSettings((s) => s.settings.pomodoro);
  const now = useNow(t.status === "running");
  if (t.status === "idle" || t.status === "done") return null;
  const ms = remainingMs(t, now, cfg) ?? elapsedMs(t, now);
  return <span className={`tabular-nums text-[length:var(--fs-xs)] ${t.status === "paused" ? "text-muted" : "text-accent-text"}`}>{formatClock(ms)}</span>;
}
