import { Segmented } from "../../components/ui/Segmented";
import { LEARN_MODES, type LearnMode } from "../../domain/learnDurations";
import type { Settings } from "../../domain/types";
import { MinutesSelect } from "./MinutesSelect";
import { Row, Toggle } from "./Row";

const MODE_LABEL: Record<LearnMode, string> = { off: "Off", suggest: "Suggest", plan: "Suggest and plan" };

/** Learned durations (D373). The 5-task minimum, 20-task window and 0.5x-3x limits are fixed, not settings. */
export function LearnRows({ s, update }: { s: Settings; update: (p: Partial<Settings>) => void }) {
  const l = s.learn;
  return (
    <>
      <Row label="Learn from my finished tasks">
        <Segmented name="learnMode" label="Learn from my finished tasks" value={l.mode} onChange={(mode) => update({ learn: { ...l, mode } })} options={LEARN_MODES.map((m) => ({ value: m, label: MODE_LABEL[m] }))} />
      </Row>
      {l.mode !== "off" && (
        <Row label="New lists">
          <Toggle checked={l.useGlobal} onChange={(useGlobal) => update({ learn: { ...l, useGlobal } })} text="Use my all-lists habit until a list has its own" />
        </Row>
      )}
    </>
  );
}

/** Study mode (D374). Length limits and per-subject defaults stay in the data, not here. */
export function StudyRows({ s, update }: { s: Settings; update: (p: Partial<Settings>) => void }) {
  const t = s.study;
  const set = (p: Partial<Settings["study"]>) => update({ study: { ...t, ...p } });
  return (
    <>
      <Row label="Study session length">
        <MinutesSelect label="Study session length" value={t.sessionMin} presets={[25, 30, 45, 60, 90].filter((m) => m >= t.minSessionMin && m <= t.maxSessionMin)} onChange={(v) => set({ sessionMin: v ?? t.sessionMin })} />
      </Row>
      <Row label="Most study per day">
        <MinutesSelect label="Most study per day" value={t.dailyCapMin} presets={[60, 120, 180, 240, 360]} onChange={(v) => set({ dailyCapMin: v ?? t.dailyCapMin })} />
      </Row>
      <Row label="Finish studying before the date">
        <select aria-label="Finish studying before the date" value={t.leadDays} onChange={(e) => set({ leadDays: Number(e.target.value) })} className="input w-auto">
          {[...new Set([0, 1, 2, 3, 7, t.leadDays])].sort((a, b) => a - b).map((d) => (
            <option key={d} value={d}>
              {d === 0 ? "On the day" : d === 1 ? "1 day before" : `${d} days before`}
            </option>
          ))}
        </select>
      </Row>
      <Row label="Review at the end">
        <select aria-label="Review at the end" value={t.reviewPct} onChange={(e) => set({ reviewPct: Number(e.target.value) })} className="input w-auto">
          {[...new Set([0, 10, 15, 20, 30, t.reviewPct])].sort((a, b) => a - b).map((p) => (
            <option key={p} value={p}>
              {p === 0 ? "None" : `${p}% of the time`}
            </option>
          ))}
        </select>
      </Row>
    </>
  );
}
