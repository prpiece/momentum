import { useMemo, useState } from "react";
import { isTauri } from "../../db/client";
import { ACCENT_PRESETS } from "../../domain/color";
import { busyBlocks } from "../../domain/setupPlan";
import { feedHost } from "../../domain/subscriptions";
import { planningHoursLabel } from "../../domain/weekFill";
import { useSync } from "../../lib/sync/engine";
import { useData } from "../../stores/data";
import { useSettings } from "../../stores/settings";
import { addSubscription } from "../../stores/subscriptions";
import { CalendarAccountsSection } from "../settings/CalendarAccountsSection";
import { bigPrimary, bigQuiet, SetupFrame, StepHead } from "./SetupFrame";

const DAYS = 6;
const WEEKDAY = new Intl.DateTimeFormat("en-US", { weekday: "short" });

/** The next days as columns, busy times from the events Momentum already has, the planning window shaded behind them (mock 25). */
function BusyGrid({ from, to }: { from: number; to: number }) {
  const events = useData((s) => s.events);
  const today = useMemo(() => new Date(new Date().setHours(0, 0, 0, 0)), []);
  const blocks = useMemo(() => busyBlocks(Object.values(events), today, DAYS), [events, today]);
  const [lo, hi] = [Math.min(from, 8 * 60), Math.max(to, 18 * 60)];
  const pct = (m: number) => `${((Math.min(Math.max(m, lo), hi) - lo) / (hi - lo)) * 100}%`;
  return (
    <div className="flex w-[560px] max-w-full flex-col gap-3 rounded-card border border-border bg-surface p-5">
      <div aria-hidden className="grid grid-cols-6 gap-1.5 text-[11px]">
        {Array.from({ length: DAYS }, (_, i) => {
          const d = new Date(today.getTime() + i * 86_400_000 + 3_600_000);
          return (
            <div key={i} className="flex flex-col gap-1">
              <span className="text-center font-semibold text-muted">{WEEKDAY.format(d)}</span>
              <div className="relative h-[300px] overflow-hidden rounded-control border border-border">
                <span className="absolute inset-x-0 bg-surface-2" style={{ top: pct(from), bottom: `calc(100% - ${pct(to)})` }} />
                {blocks
                  .filter((b) => b.day === i)
                  .map((b, k) => (
                    <span key={k} className="absolute inset-x-0.5 overflow-hidden rounded-[5px] border border-border-strong bg-surface px-1 py-0.5 font-medium text-fg-2" style={{ top: pct(b.startMin), bottom: `calc(100% - ${pct(b.endMin)})` }}>
                      {b.title}
                    </span>
                  ))}
              </div>
            </div>
          );
        })}
      </div>
      <p className="text-[length:var(--fs-sm)] text-fg-2">{blocks.length ? "Your busy times. Plans go in the shaded gaps." : "Your busy times show here once a calendar is connected. Plans go in the shaded part of the day."}</p>
    </div>
  );
}

/** Paste a calendar link (.ics): the same subscription Settings → Calendars adds. Desktop only. */
function PasteLink() {
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const add = async () => {
    if (!isTauri || busy || !url.trim()) return;
    setBusy(true);
    try {
      const err = await addSubscription(url.trim(), feedHost(url.trim()) || "Calendar", ACCENT_PRESETS[1].hex);
      setNote(err ?? "Added. Its events will show here shortly.");
      if (!err) setUrl("");
    } finally {
      setBusy(false);
    }
  };
  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        void add();
      }}
    >
      <label className="text-[length:var(--fs-sm)] font-semibold text-fg-2" htmlFor="setup-link">
        Paste a calendar link
      </label>
      <p className="-mt-1 text-[length:var(--fs-sm)] text-muted">Canvas, Moodle, Blackboard and most uni timetables give you one.</p>
      <div className="flex gap-2">
        <input id="setup-link" className="input min-w-0 flex-1" placeholder="https:// or webcal://" value={url} onChange={(e) => setUrl(e.target.value)} disabled={!isTauri} spellCheck={false} autoComplete="off" />
        <button type="submit" className="btn btn-secondary" disabled={!isTauri || busy || !url.trim()}>
          {busy ? "Adding…" : "Add"}
        </button>
      </div>
      {note && (
        <p role="status" className="text-[length:var(--fs-sm)] text-fg-2">
          {note}
        </p>
      )}
      {!isTauri && <p className="text-[length:var(--fs-sm)] text-muted">Calendar links work in the desktop app.</p>}
    </form>
  );
}

const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

/** O2: When are you already busy? Connect a calendar or paste a link, and check the hours plans may use. */
export function StepBusy({ onSkip, onNext, onAccount }: { onSkip: () => void; onNext: () => void; onAccount: () => void }) {
  const account = useSync((s) => s.account);
  const hours = useSettings((s) => s.settings.autoPlan.workingHours);
  const [editing, setEditing] = useState(false);
  const first = hours.find((d) => d.length)?.[0] ?? { start: "09:00", end: "17:00" };
  const setRange = (start: string, end: string) => {
    const { settings, update } = useSettings.getState();
    update({ autoPlan: { ...settings.autoPlan, workingHours: settings.autoPlan.workingHours.map((d) => (d.length ? [{ start, end }] : d)) } });
  };
  return (
    <SetupFrame step={2} onSkip={onSkip} preview={<BusyGrid from={toMin(first.start)} to={toMin(first.end)} />} previewLabel="Your week so far">
      <StepHead step={2} title="When are you already busy?" sub="Momentum plans around your classes, shifts and plans, so it needs to see them." />
      <div className="flex flex-col gap-4">
        {account ? (
          <CalendarAccountsSection />
        ) : (
          <div className="flex items-center justify-between gap-4 rounded-card border border-border px-4 py-3">
            <span className="text-fg-2">Google Calendar and Outlook connect through a free account.</span>
            <button type="button" className="btn btn-secondary shrink-0" onClick={onAccount}>
              Create an account
            </button>
          </div>
        )}
        <PasteLink />
        <div className="flex items-center justify-between gap-3 border-t border-bg pt-4">
          <span className="flex flex-col gap-0.5">
            <span className="font-semibold">Plan between</span>
            <span className="tabular-nums text-fg-2">{planningHoursLabel(hours)}</span>
          </span>
          <button type="button" className="btn btn-secondary" aria-expanded={editing} onClick={() => setEditing(!editing)}>
            Change
          </button>
        </div>
        {editing && (
          <div className="flex items-center gap-2">
            <input type="time" aria-label="Plan from" className="input w-auto tabular-nums" value={first.start} onChange={(e) => e.target.value && setRange(e.target.value, first.end)} />
            <span className="text-muted">to</span>
            <input type="time" aria-label="Plan until" className="input w-auto tabular-nums" value={first.end} onChange={(e) => e.target.value && setRange(first.start, e.target.value)} />
          </div>
        )}
      </div>
      <div className="mt-1 flex flex-col gap-2">
        <button type="button" className={bigPrimary} onClick={onNext}>
          Continue
        </button>
        <button type="button" className={bigQuiet} onClick={onNext}>
          Later
        </button>
      </div>
    </SetupFrame>
  );
}
