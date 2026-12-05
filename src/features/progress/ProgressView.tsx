import { useMyTasks } from "../../stores/members";
import { format } from "date-fns";
import { type ReactNode, useMemo, useState } from "react";
import { AppIcon } from "../../components/ui/AppIcon";
import { BarChart } from "../../components/ui/BarChart";
import { PageHead } from "../../components/ui/PageHead";
import { Segmented } from "../../components/ui/Segmented";
import { addDaysLocal, formatMinutes, fromLocalDate, todayLocal } from "../../domain/dates";
import { completionRate } from "../../domain/habits";
import { learnDurations } from "../../domain/learnDurations";
import { deadlineOf, deadlineTrack } from "../../domain/onTrack";
import { perfectDays, periodRanges, rangeDays, sumRange } from "../../domain/periodStats";
import { completedPerDay, completedPerWeek, dayStreaks, focusPerDay, sessionParts, type Bucket } from "../../domain/stats";
import { focusBreakdown } from "../../domain/timeReport";
import { useData } from "../../stores/data";
import { useFocus } from "../../stores/focus";
import { useHabits, valuesOf } from "../../stores/habits";
import { usePlan } from "../../stores/plan";
import { useSettings } from "../../stores/settings";
import { Heatmap } from "./Heatmap";
import { LearnCard } from "./LearnCard";
import { TimeCard } from "./TimeCard";

/** Extra trend charts (focus time) contributed by other features. */
type Section = { id: string; render: () => ReactNode };
const sections: Section[] = [];
export const addProgressSection = (s: Section) => void (sections.some((x) => x.id === s.id) || sections.push(s));

const pct = (r: number | null) => (r === null ? "–" : `${Math.round(r * 100)}%`);
const HEAT_WEEKS = 30;
const STREAK_DAYS = 120;

/** Progress (D166, D256): plain statistics. Deadlines, completions, focus and perfect days for a week or month; no scores. */
export function ProgressView() {
  const tasks = useMyTasks();
  const lists = useData((s) => s.lists);
  const habits = useHabits((s) => s.habits);
  const checkins = useHabits((s) => s.checkins);
  const sessions = useFocus((s) => s.sessions);
  const blocks = usePlan((s) => s.blocks);
  const { weekStart: ws, learn } = useSettings((s) => s.settings);
  const today = todayLocal();
  const now = useMemo(() => new Date(), [today]);
  const [kind, setKind] = useState<"week" | "month">("week");
  const [range, setRange] = useState<"days" | "weeks">("days");
  const all = useMemo(() => Object.values(tasks), [tasks]);
  const sess = useMemo(() => Object.values(sessions), [sessions]);
  const planBlocks = useMemo(() => Object.values(blocks), [blocks]);

  const year = useMemo(() => completedPerDay(all, today, 366), [all, today]);
  const heat = useMemo(() => new Map(year.slice(-HEAT_WEEKS * 7 - 7).map((b) => [b.start, b.value])), [year]);
  const days = year.slice(-14);
  const weeks = useMemo(() => completedPerWeek(all, today, 12, ws), [all, today, ws]);
  const focus14 = useMemo(() => focusPerDay(sess, today, 14), [sess, today]);
  const habitList = useMemo(() => Object.values(habits).filter((h) => !h.archived), [habits]);
  const from30 = addDaysLocal(today, -29);

  const { range: span, elapsed, prev } = useMemo(() => periodRanges(kind, today, ws), [kind, today, ws]);
  const s = useMemo(() => {
    const tail = year.slice(-366);
    const done = sumRange(tail, elapsed);
    const before = sumRange(completedPerDay(all, prev.to, 366), prev);
    const by = focusBreakdown(sess, tasks, elapsed.from, elapsed.to);
    const sessionCount = sess.filter((x) => sessionParts(x).some((p) => p.day >= elapsed.from && p.day <= elapsed.to)).length;
    const perfect = perfectDays(rangeDays(elapsed), tasks, planBlocks).count;
    const streak = dayStreaks(perfectDays(rangeDays({ from: addDaysLocal(today, 1 - STREAK_DAYS), to: today }), tasks, planBlocks).buckets);
    // Deadlines whose planned work is on pace, among open ones with something planned.
    const tracked = all
      .filter((t) => t.status === "open" && !t.deletedAt && !t.generatedFrom && deadlineOf(t))
      .map((t) => ({ t, tr: deadlineTrack(t, tasks, planBlocks, now) }))
      .filter((x) => x.tr.kind === "track");
    const behind = tracked.filter((x) => x.tr.kind === "track" && (x.tr.state === "behind" || x.tr.state === "passed"));
    // The list whose estimates are furthest off, from the learned factors.
    const { byList } = learnDurations(all, sess, { resetAt: learn.resetAt });
    const off = Object.entries(byList)
      .flatMap(([id, l]) => (l.kind === "learned" && Math.abs(l.factor - 1) >= 0.1 ? [{ id, factor: l.factor }] : []))
      .sort((a, b) => Math.abs(b.factor - 1) - Math.abs(a.factor - 1))[0];
    return { done, before, by, sessionCount, perfect, streak, tracked, behind, off };
  }, [year, all, sess, tasks, planBlocks, elapsed, prev, today, now, learn.resetAt]);

  const delta = s.done - s.before;
  const rows = [...s.by.byList.map((r) => ({ id: r.id, name: lists[r.id]?.name ?? "Deleted list", color: lists[r.id]?.color, minutes: r.minutes })), ...(s.by.unlinked > 0 ? [{ id: "other", name: "Other", color: null, minutes: s.by.unlinked }] : [])].sort((a, b) => b.minutes - a.minutes);
  const top = rows[0]?.minutes || 1;
  const avg = focus14.reduce((n, b) => n + b.value, 0) / focus14.length;
  const max = Math.max(1, ...focus14.map((b) => b.value));
  const f = (d: string) => format(fromLocalDate(d), "d MMM");

  return (
    <div className="h-full overflow-y-auto px-[var(--gutter)] pb-10 pt-2">
      <div className="mb-5">
        <PageHead title="Progress" sub={`${kind === "week" ? "This week" : "This month"} · ${f(span.from)} – ${f(span.to)}`}>
          <Segmented name="progress-kind" label="Range" value={kind} onChange={setKind} options={[{ value: "week", label: "Week" }, { value: "month", label: "Month" }]} />
        </PageHead>
      </div>

      <div className="grid grid-cols-2 gap-3.5 min-[720px]:grid-cols-4">
        <Stat strong label="Deadlines on track" value={s.tracked.length ? `${s.tracked.length - s.behind.length} of ${s.tracked.length}` : "None yet"} note={s.behind.length ? `${s.behind.map((x) => x.t.title).slice(0, 2).join(", ")} behind` : s.tracked.length ? "Nothing behind" : "Plan a deadline to follow it"} />
        <Stat label="Tasks done" value={s.done} note={delta === 0 ? "Same as the period before" : `${delta > 0 ? "+" : "−"}${Math.abs(delta)} on the period before`} />
        <Stat label="Focus time" value={formatMinutes(Math.round(s.by.total))} note={`${s.sessionCount} ${s.sessionCount === 1 ? "session" : "sessions"}`} />
        <Stat label="Perfect days" value={s.perfect} note="every block done" />
      </div>

      <div className="mt-4 grid gap-4 min-[720px]:grid-cols-2">
        <section className="card flex flex-col gap-4" aria-label="Focus by course">
          <div className="flex items-baseline justify-between gap-3">
            <h2 className="t-heading text-[length:var(--fs-lg)]">Focus by course</h2>
            <span className="text-[length:var(--fs-sm)] text-fg-2 tabular-nums">{formatMinutes(Math.round(s.by.total))} {kind === "week" ? "this week" : "this month"}</span>
          </div>
          {rows.length === 0 ? (
            <p className="text-[length:var(--fs-sm)] text-muted">No focus time yet. Start a focus session on a task to see it here.</p>
          ) : (
            <ul className="flex flex-col gap-3.5">
              {rows.slice(0, 8).map((r) => (
                <li key={r.id} className="grid grid-cols-[110px_minmax(0,1fr)_60px] items-center gap-3">
                  <span className="flex min-w-0 items-center gap-2 font-medium">
                    <span aria-hidden="true" className="h-[7px] w-[7px] shrink-0 rounded-[2px]" style={{ background: r.color ?? "var(--muted)" }} />
                    <span className="truncate">{r.name}</span>
                  </span>
                  <span className="h-2 overflow-hidden rounded bg-bg">
                    <span className="block h-2 rounded bg-muted" style={{ width: `${Math.round((r.minutes / top) * 100)}%` }} />
                  </span>
                  <span className="text-right text-fg-2 tabular-nums">{formatMinutes(Math.round(r.minutes))}</span>
                </li>
              ))}
            </ul>
          )}
          {s.off && (
            <p className="mt-auto rounded-card bg-surface-2 px-3.5 py-3 leading-normal text-fg-2">
              <span className="font-semibold text-fg">Your estimates.</span> {lists[s.off.id]?.name ?? "A list"} takes you about {Math.round(Math.abs(s.off.factor - 1) * 100)}% {s.off.factor > 1 ? "longer than" : "less than"} you plan.
              {learn.mode === "plan" && " Momentum now adds that when it plans them."}
            </p>
          )}
        </section>

        <section className="card flex flex-col gap-3.5" aria-label="Focus, last 14 days">
          <div className="flex items-baseline justify-between gap-3">
            <h2 className="t-heading text-[length:var(--fs-lg)]">Focus, last 14 days</h2>
            <span className="text-[length:var(--fs-sm)] text-fg-2 tabular-nums">avg {formatMinutes(Math.round(avg))} a day</span>
          </div>
          <div role="img" aria-label={`Focus per day, last 14 days, average ${formatMinutes(Math.round(avg))}`} className="relative flex h-[200px] items-end gap-2 border-b border-border">
            {avg > 0 && (
              <>
                <span aria-hidden="true" className="absolute inset-x-0 border-t border-dashed border-border-strong" style={{ bottom: `${(avg / max) * 100}%` }} />
                <span aria-hidden="true" className="absolute right-0 bg-surface pl-1 text-[length:var(--fs-xs)] text-muted" style={{ bottom: `calc(${(avg / max) * 100}% + 3px)` }}>avg</span>
              </>
            )}
            {focus14.map((b, i) => (
              <span key={b.start} title={`${format(fromLocalDate(b.start), "EEE d MMM")}: ${formatMinutes(Math.round(b.value))}`} className={`flex-1 rounded-t ${i === focus14.length - 1 ? "bg-fg" : "bg-border-strong"}`} style={{ height: `max(3px, ${(b.value / max) * 100}%)` }} />
            ))}
          </div>
          <div className="flex justify-between text-[length:var(--fs-xs)] text-muted">
            <span>{f(focus14[0].start)}</span>
            <span className="font-semibold text-fg">Today</span>
          </div>
          <div className="mt-auto flex items-center justify-between border-t border-bg pt-3">
            <span className="text-fg-2">Perfect-day streak</span>
            <span className="font-semibold tabular-nums">
              {s.streak.current} {s.streak.current === 1 ? "day" : "days"} <span className="font-normal text-fg-2">· best {s.streak.best}</span>
            </span>
          </div>
        </section>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-3 min-[720px]:grid-cols-4">
        <Card
          title="Tasks completed"
          className="min-[720px]:col-span-2"
          action={
            <Segmented
              name="progress-range"
              label="Chart range"
              value={range}
              onChange={setRange}
              options={[
                { value: "days", label: "14 days" },
                { value: "weeks", label: "12 weeks" },
              ]}
            />
          }
        >
          {range === "days" ? (
            <BarChart
              key="days"
              width={420}
              title="Tasks completed per day, last 14 days"
              data={days}
              label={(b: Bucket) => format(fromLocalDate(b.start), "EEE, MMM d")}
              tick={(b, i) => (i % 2 === 1 || b.start === today ? "" : format(fromLocalDate(b.start), "d MMM"))}
            />
          ) : (
            <BarChart
              key="weeks"
              width={420}
              title="Tasks completed per week, last 12 weeks"
              data={weeks}
              label={(b) => `Week of ${format(fromLocalDate(b.start), "MMM d")}`}
              tick={(b, i) => (i % 2 === 0 ? format(fromLocalDate(b.start), "MMM d") : "")}
            />
          )}
        </Card>

        <Card title="Activity" hint={`last ${HEAT_WEEKS} weeks`} className="min-[720px]:col-span-2">
          <Heatmap values={heat} today={today} weeks={HEAT_WEEKS} weekStart={ws} />
        </Card>

        {habitList.length > 0 && (
          <Card title="Habit consistency" hint="last 30 days" className="min-[720px]:col-span-4">
            <ul className="flex flex-col gap-2.5">
              {habitList
                .map((h) => ({ h, r: completionRate(h, valuesOf(checkins[h.id]), from30, today, today, ws) }))
                .sort((a, b) => (b.r ?? -1) - (a.r ?? -1))
                .map(({ h, r }) => (
                  <li key={h.id} className="grid grid-cols-[1fr_64px_36px] items-center gap-2.5 text-[length:var(--fs-sm)]" title={`${h.name}: ${pct(r)}`}>
                    <span className="flex min-w-0 items-center gap-2">
                      <AppIcon name={h.icon} size={14} color={h.color} />
                      <span className="truncate">{h.name}</span>
                    </span>
                    <span className="bar">
                      <span style={{ width: `${Math.round((r ?? 0) * 100)}%`, background: h.color }} />
                    </span>
                    <span className="text-right tabular-nums text-fg-2">{pct(r)}</span>
                  </li>
                ))}
            </ul>
          </Card>
        )}

        <div className="min-[720px]:col-span-4">
          <TimeCard />
        </div>

        <div className="min-[720px]:col-span-4">
          <LearnCard />
        </div>

        {sections.map((x) => (
          <div key={x.id} className="min-[720px]:col-span-4">
            {x.render()}
          </div>
        ))}
      </div>
    </div>
  );
}

/** A stat tile: label, the number, one grey line. The first tile of the page may carry the ink border. */
function Stat({ label, value, note, strong }: { label: string; value: ReactNode; note: string; strong?: boolean }) {
  return (
    <section className={`flex flex-col gap-1.5 rounded-panel border px-[18px] py-4 ${strong ? "border-fg" : "border-border"}`}>
      <h3 className="text-[length:var(--fs-sm)] font-medium text-fg-2">{label}</h3>
      <div className="t-stat text-[length:var(--fs-title)] leading-[var(--lh-title)]">{value}</div>
      <p className="truncate text-[length:var(--fs-sm)] text-muted">{note}</p>
    </section>
  );
}

function Card({ title, hint, action, className = "", children }: { title: string; hint?: string; action?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <section className={`card ${className}`}>
      <div className="card-h flex-wrap justify-start gap-x-3">
        <h3>{title}</h3>
        {hint && <span className="text-[length:var(--fs-sm)] text-muted">{hint}</span>}
        <div className="ml-auto">{action}</div>
      </div>
      {children}
    </section>
  );
}
