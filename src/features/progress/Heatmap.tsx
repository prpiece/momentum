import { format, startOfWeek } from "date-fns";
import { useState } from "react";
import { addDaysLocal, fromLocalDate, toLocalDate } from "../../domain/dates";
import { heatLevel } from "../../domain/stats";
import type { LocalDate, WeekStart } from "../../domain/types";

/** Accent steps for heat levels 1–4 (0 is the empty-cell gray). One hue, light to dark. */
const STEP = [0, 25, 50, 75, 100];
const fill = (level: number) => (level === 0 ? "var(--surface-2)" : `color-mix(in srgb, var(--accent) ${STEP[level]}%, var(--surface))`);

/** GitHub-style calendar of completions: one column per week, one row per weekday. */
export function Heatmap({ values, today, weeks, weekStart }: { values: Map<LocalDate, number>; today: LocalDate; weeks: number; weekStart: WeekStart }) {
  const [hover, setHover] = useState<LocalDate | null>(null);
  const first = addDaysLocal(toLocalDate(startOfWeek(fromLocalDate(today), { weekStartsOn: weekStart })), -(weeks - 1) * 7);
  const cols = Array.from({ length: weeks }, (_, w) => Array.from({ length: 7 }, (_, d) => addDaysLocal(first, w * 7 + d)));
  let total = 0;
  let max = 0;
  let busiest: LocalDate | undefined;
  for (const col of cols) {
    for (const d of col) {
      if (d > today) continue;
      const n = values.get(d) ?? 0;
      total += n;
      if (n > max) {
        max = n;
        busiest = d;
      }
    }
  }
  const shown = hover ?? null;
  const summary = `Completions per day, last ${weeks} weeks: ${total} tasks${busiest ? `, most on ${format(fromLocalDate(busiest), "MMMM d")} with ${max}` : ""}`;

  return (
    <figure>
      <div className="mb-2 h-5 text-[length:var(--fs-sm)] text-fg-2" aria-live="polite">
        {shown ? (
          <>
            <span className="font-semibold text-fg">{values.get(shown) ?? 0} tasks</span> · {format(fromLocalDate(shown), "EEEE, MMM d")}
          </>
        ) : (
          <>
            <span className="font-semibold text-fg">{total} tasks</span> in the last {weeks} weeks
          </>
        )}
      </div>
      <div className="pb-1">
        <div className="grid gap-[3px]" style={{ gridTemplateColumns: `repeat(${weeks}, minmax(0, 1fr))` }} role="img" aria-label={summary} onMouseLeave={() => setHover(null)}>
          {cols.map((col, w) => (
            <div key={w} className="flex flex-col gap-[3px]">
              {col.map((d) =>
                d > today ? (
                  <span key={d} className="aspect-square" />
                ) : (
                  <span
                    key={d}
                    onMouseEnter={() => setHover(d)}
                    className={`anim-fade aspect-square rounded-xs transition-transform duration-[var(--dur)] ${hover === d ? "ring-1 ring-accent-text" : ""}`}
                    style={{ background: fill(heatLevel(values.get(d) ?? 0, max)), animationDelay: `${w * 12}ms`, animationFillMode: "backwards" }}
                  />
                ),
              )}
            </div>
          ))}
        </div>
      </div>
      <figcaption className="mt-2 flex items-center justify-end gap-1 text-[length:var(--fs-xs)] text-muted">
        Less
        {[0, 1, 2, 3, 4].map((l) => (
          <span key={l} className="size-2.5 rounded-xs" style={{ background: fill(l) }} />
        ))}
        More
      </figcaption>
    </figure>
  );
}
