import { CalendarCheck } from "lucide-react";
import { hoursText } from "../../domain/setupPlan";
import { useSettings } from "../../stores/settings";
import type { LocalDate } from "../../domain/types";
import { formatTime, fromLocalDate } from "../../domain/dates";
import { bigPrimary, bigQuiet, SetupFrame } from "./SetupFrame";

/** What step 3 made, for step 4 to report. */
export type Outcome =
  | { kind: "none" }
  | { kind: "study"; title: string; deadline: LocalDate; sessions: number; minutes: number; short: number; first: string | null }
  | { kind: "week"; count: number; minutes: number; unplaced: number; busiest: string | null; split: string | null };

const LONG_DAY = new Intl.DateTimeFormat("en-US", { weekday: "short", day: "numeric", month: "short" });

const When = ({ title, rows }: { title: string; rows: [string, string][] }) => (
  <div className="flex flex-col gap-3.5">
    <span className="font-semibold">{title}</span>
    <ul className="flex flex-col gap-3">
      {rows.map(([a, b]) => (
        <li key={a} className="leading-normal">
          <span className="font-semibold">{a}</span> <span className="text-fg-2">· {b}</span>
        </li>
      ))}
    </ul>
  </div>
);

/** O4: the result in one sentence, and what happens from here (mock 28, 30). */
export function StepDone({ outcome, onOpenToday, onMore }: { outcome: Outcome; onOpenToday: () => void; onMore: () => void }) {
  const fmt = useSettings((s) => s.settings.timeFormat);
  const study = outcome.kind === "study";
  const week = outcome.kind === "week";
  const fine = study ? outcome.short === 0 : week ? outcome.unplaced === 0 : true;
  const title = study ? (fine ? "Your study plan is ready. You’re on track." : "Your study plan is ready. It’s tight.") : week ? (fine ? "Your week fits." : "Most of your week fits.") : "You’re all set.";
  const first = study && outcome.first ? new Date(outcome.first) : null;
  const firstWhen = first ? `${first.toDateString() === new Date(Date.now() + 86_400_000).toDateString() ? "tomorrow" : first.toDateString() === new Date().toDateString() ? "today" : LONG_DAY.format(first)} at ${formatTime(first, fmt)}` : null;
  const sub = study
    ? firstWhen
      ? `Your first session is ${firstWhen}.`
      : "Sessions appear on Today as their day comes."
    : week
      ? [outcome.busiest, outcome.split, outcome.unplaced ? `${outcome.unplaced} didn’t fit before their dates; see Doesn’t fit in Plan my day.` : null].filter(Boolean).join(" ")
      : "Add a task with N, or open Today to start.";
  const card = study
    ? { head: `${outcome.title} · ${LONG_DAY.format(fromLocalDate(outcome.deadline))}`, line: `${outcome.sessions} sessions · ${hoursText(outcome.minutes)} · 0 of ${outcome.sessions} done`, badge: fine ? "On track" : `${hoursText(outcome.short)} short` }
    : week
      ? { head: "This week", line: `${outcome.count} tasks · ${hoursText(outcome.minutes)}`, badge: fine ? "Fits" : `${outcome.unplaced} don’t fit` }
      : null;
  return (
    <SetupFrame
      step={null}
      onSkip={onOpenToday}
      previewLabel="Your plan"
      preview={
        card && (
          <div className="flex w-[540px] max-w-full flex-col gap-2 rounded-panel border border-border bg-surface p-[22px]">
            <div className="flex items-center justify-between gap-3">
              <span className="font-semibold">{card.head}</span>
              <span className={`rounded-full px-2.5 py-1 text-[length:var(--fs-sm)] font-semibold ${fine ? "bg-surface-2 text-fg-2" : "bg-danger-soft text-danger"}`}>{card.badge}</span>
            </div>
            <span className="tabular-nums text-fg-2">{card.line}</span>
          </div>
        )
      }
    >
      <div className="flex flex-col gap-3">
        <span className="grid size-10 place-items-center rounded-full bg-surface-2 text-fg-2">
          <CalendarCheck size={20} strokeWidth={1.75} aria-hidden />
        </span>
        <h1 className="text-[length:var(--fs-display)] font-[650] leading-[1.1] tracking-[-0.035em] max-[719px]:text-[length:var(--fs-title)]">{title}</h1>
        <p className="text-[length:var(--fs-lg)] leading-normal text-fg-2">{sub}</p>
      </div>
      {study && (
        <When
          title="What happens next"
          rows={[
            ["Every morning", "Today shows the day’s sessions between your classes."],
            ["If you fall behind", "the deadline offers one tap to add a catch-up session."],
            ["Every evening", "Shut down tidies what’s left and shows tomorrow."],
          ]}
        />
      )}
      {week && (
        <When
          title="What happens next"
          rows={[
            ["Every morning", "Today shows your blocks between meetings."],
            ["When a meeting moves", "the plan shifts and tells you what moved, with Undo."],
            ["Every evening", "Shut down tidies what’s left and shows tomorrow."],
          ]}
        />
      )}
      <div className="mt-1 flex flex-col gap-2">
        <button type="button" className={bigPrimary} onClick={onOpenToday}>
          Open Today
        </button>
        <button type="button" className={bigQuiet} onClick={onMore}>
          {study ? "Add another deadline" : "See the week"}
        </button>
      </div>
    </SetupFrame>
  );
}
