import { SETUP_VERSION } from "../../domain/settings";
import { Check } from "lucide-react";
import { useState } from "react";
import { create } from "zustand";
import { fillPreviewLine, followsFill, planningHours, vocab, WEEK_FILLS, type WeekFill } from "../../domain/weekFill";
import type { ViewId } from "../../domain/types";
import { loadSampleData } from "../../lib/sampleData";
import { useAppVersion } from "../../lib/updater";
import { openSettingsPage, useSettings } from "../../stores/settings";
import { go } from "../../stores/ui";
import { StepBusy } from "./StepBusy";
import { StepDeadline } from "./StepDeadline";
import { StepDone, type Outcome } from "./StepDone";
import { StepTasks } from "./StepTasks";
import { bigPrimary, bigQuiet, SetupFrame, StepHead } from "./SetupFrame";

const useSetup = create<{ open: boolean }>(() => ({ open: false }));
/** Settings → General → Set up again. */
export const reopenSetup = () => useSetup.setState({ open: true });

const FILL_TEXT: Record<WeekFill, { title: string; line: string; phone: string }> = {
  studying: { title: "Studying", line: "University, college, school or a course", phone: "Courses, deadlines and study sessions" },
  working: { title: "Working", line: "A job, shifts or freelancing", phone: "Lists, due dates and work sessions, 9 to 5" },
  both: { title: "Both", line: "Studying and working at the same time", phone: "Study plans that fit around your shifts" },
  life: { title: "Mostly life", line: "Home, errands, health and side projects", phone: "Home, errands and habits, every day" },
};

/** A small picture of Today in the answer's words (mock 23, right side). */
function TodayPreview({ fill }: { fill: WeekFill }) {
  const words = vocab(fill);
  const study = words.lists === "Courses";
  const dots = ["var(--l-violet)", "var(--l-amber)", "var(--l-green)"];
  const names = study ? ["CHEM 201", "HIST 110", "MATH 221"] : ["Q1 launch", "Hiring", "Admin"];
  return (
    <>
      <div aria-hidden className="flex max-[719px]:hidden h-[420px] w-[620px] max-w-full rounded-2xl bg-border p-1.5 text-[length:var(--fs-xs)] shadow-float">
        <div className="flex w-[150px] flex-col gap-1 p-3 text-fg-2">
          <span className="pb-2 font-[650] text-fg">Momentum</span>
          <span className="rounded-[7px] bg-surface px-2 py-[5px] font-semibold text-fg">Today</span>
          <span className="px-2 py-[5px]">Inbox</span>
          <span className="px-2 py-[5px]">Calendar</span>
          <span className="px-2 pb-0.5 pt-2.5 text-[10.5px] font-semibold text-muted">{words.lists}</span>
          {names.map((n, i) => (
            <span key={n} className="flex items-center gap-[7px] px-2 py-1">
              <span className="size-1.5 rounded-[2px]" style={{ background: dots[i] }} />
              {n}
            </span>
          ))}
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-3 rounded-[11px] border border-border bg-surface p-4">
          <div className="flex items-baseline justify-between">
            <span className="text-[17px] font-[650] tracking-[-0.02em]">Today</span>
            <span className="text-muted">{study ? "4 sessions · done by 20:00" : "4 blocks · done by 17:00"}</span>
          </div>
          <div className="rounded-control bg-surface-2 px-3 py-2 text-fg-2">{study ? "Lecture · CHEM 201" : "Standup · 09:30"}</div>
          <div className="flex items-center gap-3 rounded-control border border-fg px-3 py-2.5">
            <span className="text-[11px] font-semibold text-muted">Now</span>
            <span className="flex-1 font-semibold">{study ? "Study for Chem final" : "Finish the launch deck"}</span>
            <span className="rounded-full bg-fg px-2.5 py-1 text-[11px] font-semibold text-bg">Start focus</span>
          </div>
          <div className="rounded-control bg-surface-2 px-3 py-2 text-fg-2">{study ? "Outline the essay · 45m" : "Review the pull request · 45m"}</div>
          <div className="mt-1 flex items-center justify-between rounded-control border border-border px-3 py-2">
            <span className="font-semibold">{study ? "Chem final" : "Launch deck"}</span>
            <span className="text-muted">{study ? "21 days · On track" : "Friday · On track"}</span>
          </div>
        </div>
      </div>
      <p className="max-w-[560px] text-center text-[length:var(--fs-lg)] leading-normal text-fg-2">{fillPreviewLine(fill)}</p>
    </>
  );
}

/**
 * First-run setup (mock 23–30, PLAN D385): four steps that ask what fills your week, which calendars to plan around,
 * the next deadline (or this week's tasks) and show the plan. Skipping is always there. It opens until `settings.onboarded`,
 * and again from Settings → General → Set up again. The short tour (Tour.tsx) stays a palette command.
 */
export function Onboarding() {
  const onboarded = useSettings((s) => s.settings.onboarded && s.settings.setupVersion >= SETUP_VERSION);
  const saved = useSettings((s) => s.settings.weekFill);
  const forced = useSetup((s) => s.open);
  const version = useAppVersion();
  const [step, setStep] = useState(1);
  // Read the saved answer when it arrives (settings hydrate after mount); someone from before v2 starts on Both.
  const [picked, setFill] = useState<WeekFill | null>(null);
  const before = useSettings((s) => s.settings.onboarded); // set up before v2 (D387)
  const fill: WeekFill = picked ?? saved ?? (before ? "both" : "studying");
  const [outcome, setOutcome] = useState<Outcome>({ kind: "none" });
  const study = fill === "studying" || fill === "both";
  const phone = typeof window !== "undefined" && window.matchMedia("(max-width: 719px)").matches;

  if (onboarded && !forced) return null;

  const close = (to: ViewId | null = "today") => {
    const { settings, update } = useSettings.getState();
    // A new install has seen everything up to now, so nothing shows as "New:" until the next update.
    const gs = settings.gettingStarted;
    update({ onboarded: true, setupVersion: SETUP_VERSION, gettingStarted: gs.seenVersion || !version ? gs : { ...gs, seenVersion: version } });
    useSetup.setState({ open: false });
    setFill(null);
    setStep(1);
    setOutcome({ kind: "none" });
    if (to) go(to);
  };
  const chooseFill = () => {
    const { settings, update } = useSettings.getState();
    // People who set up before v2 keep their planning hours (D387); otherwise hours follow the answer until edited.
    const earlier = settings.onboarded && settings.setupVersion < SETUP_VERSION;
    const moves = !earlier && followsFill(settings.autoPlan.workingHours, settings.weekFill);
    update({ weekFill: fill, ...(moves && { autoPlan: { ...settings.autoPlan, workingHours: planningHours(fill) } }) });
  };
  const onSkip = () => close();

  if (step === 1)
    return (
      <SetupFrame step={1} onSkip={onSkip} preview={<TodayPreview fill={fill} />} previewLabel="Preview of Today">
        <StepHead step={1} title="What fills your week?" sub={phone ? "Momentum sets itself up around it. Change it any time in Settings." : "Momentum sets itself up around it. You can change this any time in Settings."} />
        <fieldset className="flex flex-col gap-2">
          <legend className="sr-only">What fills your week</legend>
          {WEEK_FILLS.map((f) => (
            <label key={f} className={`relative flex min-h-16 cursor-pointer items-center gap-3.5 rounded-[14px] border bg-surface px-4 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent-text ${f === fill ? "border-fg" : "border-border"}`}>
              <input type="radio" name="who" checked={f === fill} onChange={() => setFill(f)} className="sr-only" />
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="text-[length:var(--fs-lg)] font-semibold">{FILL_TEXT[f].title}</span>
                <span className="text-[length:var(--fs-sm)] text-fg-2">{phone ? FILL_TEXT[f].phone : FILL_TEXT[f].line}</span>
              </span>
              <span aria-hidden className={`grid size-5 place-items-center rounded-full ${f === fill ? "bg-fg text-bg" : "border border-border-strong bg-surface"}`}>
                {f === fill && <Check size={12} strokeWidth={3} />}
              </span>
            </label>
          ))}
        </fieldset>
        <div className="mt-1 flex flex-col gap-2">
          <button type="button" className={bigPrimary} onClick={() => (chooseFill(), setStep(2))}>
            Continue
          </button>
          <button
            type="button"
            className={bigQuiet}
            onClick={() => {
              chooseFill();
              loadSampleData(undefined, fill);
              close();
            }}
          >
            Just looking: open sample data
          </button>
        </div>
      </SetupFrame>
    );

  if (step === 2) return <StepBusy onSkip={onSkip} onNext={() => setStep(3)} onAccount={() => (openSettingsPage("settings-account"), close("settings"))} />;

  if (step === 3)
    return study ? (
      <StepDeadline onSkip={onSkip} onNext={(o) => (setOutcome(o), setStep(4))} />
    ) : (
      <StepTasks onSkip={onSkip} onNext={(o) => (setOutcome(o), setStep(4))} onImported={() => close("today")} />
    );

  return <StepDone outcome={outcome} onOpenToday={() => close("today")} onMore={() => (study ? setStep(3) : close("calendar"))} />;
}
