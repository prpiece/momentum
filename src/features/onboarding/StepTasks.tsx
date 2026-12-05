import { useMemo, useState } from "react";
import { hoursText, parseWeekTasks, weekSummary } from "../../domain/setupPlan";
import { addTask, useData } from "../../stores/data";
import { replan } from "../../stores/plan";
import { useSettings } from "../../stores/settings";
import { startExternalImport } from "../tasks/startExternalImport";
import { bigPrimary, bigQuiet, SetupFrame, StepHead } from "./SetupFrame";
import type { Outcome } from "./StepDone";

const WEEKDAY = new Intl.DateTimeFormat("en-US", { weekday: "long" });
const dayOf = (iso: string) => new Date(iso).toDateString();

/** O3 for working and mostly life: this week's tasks, one per line, placed into free time (mock 27). */
export function StepTasks({ onSkip, onNext, onImported }: { onSkip: () => void; onNext: (o: Outcome) => void; onImported: () => void }) {
  const hours = useSettings((s) => s.settings.autoPlan);
  const events = useData((s) => s.events);
  const eventCount = useMemo(() => Object.keys(events).length, [events]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const tasks = useMemo(() => parseWeekTasks(text, new Date()), [text]);
  const sum = weekSummary(tasks);
  const range = hours.workingHours.find((d) => d.length)?.[0] ?? { start: "09:00", end: "17:00" };

  const plan = async () => {
    if (!tasks.length || busy) return;
    setBusy(true);
    try {
      const made = tasks.map((t) => addTask({ title: t.title, durationMin: t.durationMin, deadline: t.deadline }, "bottom"));
      const { settings, update } = useSettings.getState();
      // The planner needs auto-plan on to place the tasks.
      if (!settings.autoPlan.on) update({ autoPlan: { ...settings.autoPlan, on: true } });
      const result = await replan();
      const mine = new Set(made.map((t) => t.id));
      const blocks = (result?.blocks ?? []).filter((b) => mine.has(b.key));
      const perDay = new Map<string, number>();
      for (const b of blocks) perDay.set(dayOf(b.start), (perDay.get(dayOf(b.start)) ?? 0) + (Date.parse(b.end) - Date.parse(b.start)) / 60_000);
      const busiest = [...perDay].sort((a, b) => b[1] - a[1])[0];
      const split = blocks.find((b) => b.chunks > 1);
      onNext({
        kind: "week",
        count: tasks.length,
        minutes: tasks.reduce((n, t) => n + t.durationMin, 0),
        unplaced: (result?.unplaced ?? []).filter((u) => mine.has(u.key)).length,
        busiest: busiest ? `${WEEKDAY.format(new Date(busiest[0]))} is the busiest day, with ${hoursText(busiest[1])} booked.` : null,
        split: split ? `${made.find((t) => t.id === split.key)?.title ?? "A task"} is split into ${split.chunks} blocks.` : null,
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <SetupFrame
      step={3}
      onSkip={onSkip}
      previewLabel="What Plan my week will do"
      preview={
        <div className="flex w-[540px] max-w-full flex-col gap-3.5 rounded-panel border border-border bg-surface p-[22px]">
          <span className="text-[length:var(--fs-sm)] font-semibold text-muted">What Plan my week will do</span>
          <div className="flex flex-col gap-1.5">
            <span className="text-[19px] font-[650] leading-tight tracking-[-0.02em]">
              Put each task in a free slot between {range.start.replace(/^0/, "")} and {range.end.replace(/^0/, "")}
            </span>
            <span className="leading-normal text-fg-2">
              {eventCount ? `Around the ${eventCount} events in your calendar. ` : ""}Anything due sooner goes first. Long tasks are split into blocks{hours.maxChunkMin ? ` of up to ${hours.maxChunkMin} minutes` : ""}.
            </span>
          </div>
          {tasks.length > 0 && (
            <ul aria-label="Your tasks" className="flex flex-col gap-1.5">
              {tasks.map((t, i) => (
                <li key={i} className="flex items-center justify-between gap-3 rounded-control border border-border px-3 py-2 text-[length:var(--fs-sm)]">
                  <span className="truncate font-medium">{t.title}</span>
                  <span className="shrink-0 tabular-nums text-muted">
                    {t.durationMin}m{t.deadline ? ` · due ${WEEKDAY.format(new Date(`${t.deadline}T12:00:00`))}` : ""}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      }
    >
      <StepHead step={3} title="What has to get done this week?" sub="One per line. Add how long it takes or when it’s due if you know (“3h”, “fri”)." />
      <div className="flex flex-col gap-3.5">
        <label className="flex flex-col gap-1.5 text-[length:var(--fs-sm)] font-semibold text-fg-2">
          This week’s tasks
          <textarea className="input min-h-[150px] resize-y py-2.5 text-[length:var(--fs-lg)] font-normal leading-normal text-fg" value={text} onChange={(e) => setText(e.target.value)} placeholder={"Finish the launch deck 3h fri\nReview Sam’s pull request 45m\nBook the dentist"} autoFocus />
        </label>
        {sum && (
          <div role="status" className="flex flex-col gap-0.5">
            <span className="font-semibold tabular-nums">{sum.line}</span>
            {sum.note && <span className="text-fg-2">{sum.note}</span>}
          </div>
        )}
      </div>
      <div className="mt-1 flex flex-col gap-2">
        <button type="button" className={bigPrimary} disabled={!tasks.length || busy} onClick={() => void plan()}>
          {busy ? "Planning…" : "Plan my week"}
        </button>
        <button type="button" className={bigQuiet} onClick={() => onNext({ kind: "none" })}>
          Start empty
        </button>
        <button
          type="button"
          className="text-[length:var(--fs-sm)] text-fg-2 underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-accent-text"
          onClick={() => {
            onImported();
            void startExternalImport();
          }}
        >
          Import from Todoist, TickTick, Google Tasks or Apple Reminders
        </button>
      </div>
    </SetupFrame>
  );
}
