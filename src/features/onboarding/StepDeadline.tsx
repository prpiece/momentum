import { useMemo, useState } from "react";
import { addDaysLocal, fromLocalDate, todayLocal } from "../../domain/dates";
import { hoursText, STUDY_TARGET_MIN, studyPreview } from "../../domain/setupPlan";
import { STUDY_MODES, type StudyMode } from "../../domain/study";
import { addTask, useData } from "../../stores/data";
import { usePlan } from "../../stores/plan";
import { useSettings } from "../../stores/settings";
import { planStudying } from "../../stores/study";
import { bigPrimary, SetupFrame, StepHead } from "./SetupFrame";
import type { Outcome } from "./StepDone";

const KIND_LABEL: Record<StudyMode, string> = { exam: "Exam", assignment: "Assignment" };
const DAY = new Intl.DateTimeFormat("en-US", { weekday: "short" });

/** The next Friday, never today. */
const nextFriday = (today: string) => addDaysLocal(today, ((5 - fromLocalDate(today).getDay() + 7) % 7) || 7);

/** O3 for studying and both: one exam or assignment, planned into study sessions (mock 26). */
export function StepDeadline({ onSkip, onNext }: { onSkip: () => void; onNext: (o: Outcome) => void }) {
  const today = todayLocal();
  const prefs = useSettings((s) => s.settings.study);
  const events = useData((s) => s.events);
  const eventCount = useMemo(() => Object.keys(events).length, [events]);
  const [what, setWhat] = useState("");
  const [when, setWhen] = useState("");
  const [mode, setMode] = useState<StudyMode>("exam");
  const [busy, setBusy] = useState(false);
  const ready = what.trim() !== "" && when > today;
  const preview = useMemo(() => studyPreview(mode, today, when || null, prefs), [mode, today, when, prefs]);
  const examples: [string, () => void][] = [
    ["Essay due Friday", () => (setWhat("Essay"), setWhen(nextFriday(today)), setMode("assignment"))],
    ["Midterm in 2 weeks", () => (setWhat("Midterm"), setWhen(addDaysLocal(today, 14)), setMode("exam"))],
  ];

  const plan = async () => {
    if (!ready || busy) return;
    setBusy(true);
    try {
      const title = what.trim();
      const t = addTask({ title, deadline: when, study: { kind: "plan", mode, targetMin: STUDY_TARGET_MIN[mode], weight: 2, leadDays: null, paused: false } });
      const { settings, update } = useSettings.getState();
      // The planner needs auto-plan on to place the sessions.
      if (!settings.autoPlan.on) update({ autoPlan: { ...settings.autoPlan, on: true } });
      const out = await planStudying();
      const sessions = Object.values(useData.getState().tasks).filter((x) => x.generatedFrom === t.id && !x.deletedAt);
      const ids = new Set(sessions.map((x) => x.id));
      const first = Object.values(usePlan.getState().blocks).filter((b) => ids.has(b.taskId)).sort((a, b) => a.start.localeCompare(b.start))[0];
      onNext({ kind: "study", title, deadline: when, sessions: sessions.length, minutes: sessions.reduce((n, x) => n + (x.durationMin ?? 0), 0), short: out.short[t.id] ?? 0, first: first?.start ?? null });
    } finally {
      setBusy(false);
    }
  };

  return (
    <SetupFrame
      step={3}
      onSkip={onSkip}
      previewLabel="What Plan it will do"
      preview={
        <div className="flex w-[540px] max-w-full flex-col gap-3.5 rounded-panel border border-border bg-surface p-[22px]">
          <span className="text-[length:var(--fs-sm)] font-semibold text-muted">What Plan it will do</span>
          <div className="flex flex-col gap-1.5">
            <span className="text-[19px] font-[650] leading-tight tracking-[-0.02em]">
              About {hoursText(preview.totalMin)} of study for {mode === "exam" ? "an exam" : "an assignment"}, in {preview.sessionMin}-minute sessions
            </span>
            <span className="leading-normal text-fg-2">
              Placed in the gaps {eventCount ? "between your calendar events" : "of your planning hours"}, finishing the day before. You can change all of it afterwards.
            </span>
          </div>
          <div aria-hidden className="grid grid-cols-7 gap-1 text-[11px]">
            {preview.days.slice(0, 7).map((d) => (
              <span key={d.date} className="pb-0.5 text-center font-semibold text-muted">
                {DAY.format(fromLocalDate(d.date))}
              </span>
            ))}
            {preview.days.map((d) => (
              <span key={d.date} className={`flex h-11 flex-col justify-between rounded-control border border-border px-[7px] py-[5px] ${d.date >= when && when ? "bg-surface-2 text-muted" : "bg-surface"}`}>
                <span className="font-semibold tabular-nums">{Number(d.date.slice(8))}</span>
                {d.session && <span className="font-medium text-fg-2">{preview.sessionMin}m</span>}
              </span>
            ))}
          </div>
        </div>
      }
    >
      <StepHead step={3} title="What’s your next deadline?" sub="One exam or assignment is enough. Momentum plans the study time and tells you if you’re on track." />
      <form
        className="flex flex-col gap-3.5"
        onSubmit={(e) => {
          e.preventDefault();
          void plan();
        }}
      >
        <label className="flex flex-col gap-1.5 text-[length:var(--fs-sm)] font-semibold text-fg-2">
          What is it
          <input className="input h-11 text-[length:var(--fs-lg)] font-normal text-fg" value={what} onChange={(e) => setWhat(e.target.value)} placeholder="Chem final exam" autoFocus />
        </label>
        <div className="flex gap-2.5 max-[719px]:flex-col">
          <label className="flex min-w-0 flex-1 flex-col gap-1.5 text-[length:var(--fs-sm)] font-semibold text-fg-2">
            When
            <input type="date" className="input h-11 text-[length:var(--fs-lg)] font-normal tabular-nums text-fg" min={addDaysLocal(today, 1)} value={when} onChange={(e) => setWhen(e.target.value)} />
          </label>
          <div className="flex flex-col gap-1.5 text-[length:var(--fs-sm)] font-semibold text-fg-2">
            Kind
            <div role="group" aria-label="Kind of deadline" className="seg h-11">
              {STUDY_MODES.map((m) => (
                <button key={m} type="button" aria-pressed={m === mode} onClick={() => setMode(m)} className={`seg-item px-3.5 ${m === mode ? "is-on" : ""}`}>
                  {KIND_LABEL[m]}
                </button>
              ))}
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-0.5 text-fg-2">Or try</span>
          {examples.map(([label, run]) => (
            <button key={label} type="button" className="chip" onClick={run}>
              {label}
            </button>
          ))}
        </div>
        <div className="mt-1.5 flex gap-2">
          <button type="submit" className={`${bigPrimary} flex-1`} disabled={!ready || busy}>
            {busy ? "Planning…" : "Plan it"}
          </button>
          <button type="button" className="btn btn-secondary h-[46px] rounded-[12px] px-[18px]" onClick={() => onNext({ kind: "none" })}>
            Nothing due yet
          </button>
        </div>
      </form>
    </SetupFrame>
  );
}
