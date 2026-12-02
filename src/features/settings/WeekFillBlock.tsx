import { useMemo, useState } from "react";
import { Segmented } from "../../components/ui/Segmented";
import { fillSwitchNote, followsFill, planningHours, sampleWeekLabel, WEEK_FILL_LABEL, WEEK_FILLS, type WeekFill } from "../../domain/weekFill";
import { hasSampleData, loadSampleData, removeSampleData } from "../../lib/sampleData";
import { useSettings } from "../../stores/settings";
import { type Settings } from "../../domain/types";
import { useData } from "../../stores/data";
import { toast } from "../../stores/ui";

/** "What fills your week" (D385): the answer, its switched note with Undo, and the planning hours that follow it. Applies at once, like Undo. */
export function WeekFillBlock({ s, update }: { s: Settings; update: (p: Partial<Settings>) => void }) {
  const [note, setNote] = useState<{ text: string; undo: Partial<Settings> } | null>(null);
  const apply = (patch: Partial<Settings>) => (useSettings.getState().update(patch), update(patch));
  const choose = (fill: WeekFill) => {
    if (fill === s.weekFill) return;
    const moves = followsFill(s.autoPlan.workingHours, s.weekFill);
    apply({ weekFill: fill, ...(moves && { autoPlan: { ...s.autoPlan, workingHours: planningHours(fill) } }) });
    setNote({ text: fillSwitchNote(s.weekFill, fill, moves), undo: { weekFill: s.weekFill, autoPlan: s.autoPlan } });
  };
  return (
    <div className="flex flex-col gap-3.5">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <div className="flex flex-col gap-[3px]">
          <span className="font-semibold">What fills your week</span>
          <span className="text-[length:var(--fs-sm)] text-fg-2">Sets names, planning hours and sample data. Never changes your tasks.</span>
        </div>
        <Segmented name="weekFill" label="What fills your week" value={s.weekFill ?? "working"} onChange={choose} options={WEEK_FILLS.map((f) => ({ value: f, label: WEEK_FILL_LABEL[f] }))} />
      </div>
      {note && (
        <div role="status" className="flex items-center justify-between gap-4 rounded-card border border-fg py-3 pl-3.5 pr-3">
          <span className="leading-normal">{note.text}</span>
          <button type="button" className="btn btn-secondary btn-sm shrink-0" onClick={() => (apply(note.undo), setNote(null))}>
            Undo
          </button>
        </div>
      )}
    </div>
  );
}

/** Adds the sample week for the current answer, or removes exactly what it added. */
export function SampleWeek({ fill }: { fill: WeekFill | null }) {
  const folders = useData((st) => st.folders);
  const has = useMemo(() => hasSampleData() && Object.keys(folders).length > 0, [folders]);
  return (
    <button
      type="button"
      className="btn btn-secondary"
      onClick={() => {
        if (has) (removeSampleData(), toast("Sample data removed."));
        else if (loadSampleData()) toast("Added the “Sample data” folder. Remove it here any time.");
      }}
    >
      {has ? "Remove sample data" : sampleWeekLabel(fill)}
    </button>
  );
}
