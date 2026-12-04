import { formatTime } from "../../domain/dates";
import { ChevronDown, Trash2 } from "lucide-react";
import { Segmented } from "../../components/ui/Segmented";
import { Row, Toggle } from "./Row";
import { trayName } from "../../lib/platform";
import { TagsSection } from "./TagsSection";
import { followsFill, planningHoursLabel } from "../../domain/weekFill";
import { reopenSetup } from "../onboarding/Onboarding";
import { DATE_FORMATS, PRIORITIES, PRIORITY_LABEL, SHARED_TASKS_LABEL, SHARED_TASKS_MODES, type Settings, type ViewId } from "../../domain/types";
import { useData } from "../../stores/data";
import { HOME_NAV, MODULE_NAV, SMART_LIST_NAV } from "../shell/nav";
import { Card, type SetFn } from "./SettingsCard";
import { ShortcutInput } from "./ShortcutInput";
import { SampleWeek, WeekFillBlock } from "./WeekFillBlock";
import { VoiceBlock } from "./VoiceBlock";

const DEFAULT_VIEWS: { id: ViewId; label: string }[] = [HOME_NAV, ...SMART_LIST_NAV, ...MODULE_NAV].filter((n) => n.id !== "trash");

export function GeneralPage({ s, update, set, setShortcut, open }: { s: Settings; update: (p: Partial<Settings>) => void; set: SetFn; setShortcut: (which: "quickAddShortcut" | "voiceShortcut" | "miniShortcut", v: string) => void; open: (id: string | null, label?: string | null) => void }) {
  const lists = useData((st) => st.lists);
  return (
      <Card>
        <WeekFillBlock s={s} update={update} />
        <Row label="Planning hours" hint={followsFill(s.autoPlan.workingHours, s.weekFill) ? "Follows “What fills your week” until you change it here." : "Set by you. Change them under Planning."}>
          <button type="button" className="btn btn-secondary" onClick={() => open("settings-planning", "Auto-plan")}>
            {planningHoursLabel(s.autoPlan.workingHours)}
            <ChevronDown size={13} className="text-muted" aria-hidden />
          </button>
        </Row>
        <Row label="Open to" hint="What you see when Momentum starts.">
          <select
            aria-label="Open to"
            value={s.defaultView}
            onChange={(e) => {
              const v = DEFAULT_VIEWS.find((d) => d.id === e.target.value);
              if (v) update({ defaultView: v.id });
            }}
            className="input w-auto"
          >
            {DEFAULT_VIEWS.map((v) => (
              <option key={v.id} value={v.id}>
                {v.label}
              </option>
            ))}
          </select>
        </Row>
        <Row label="Week starts on" hint="Calendar and weekly review.">
          <Segmented
            name="weekStart"
            label="Week starts on"
            value={s.weekStart}
            onChange={set("weekStart")}
            options={[
              { value: 1, label: "Monday" },
              { value: 0, label: "Sunday" },
              { value: 6, label: "Saturday" },
            ]}
          />
        </Row>
        <Row label="Day ends at">
          <select
            aria-label="Day ends at"
            title="Before this hour it still counts as the day before, for Today, overdue and habits"
            value={s.dayEndHour}
            onChange={(e) => update({ dayEndHour: Number(e.target.value) })}
            className="input w-auto tabular-nums"
          >
            {[0, 1, 2, 3, 4, 5].map((h) => (
              <option key={h} value={h}>
                {formatTime(new Date(2026, 0, 1, h), s.timeFormat)}
              </option>
            ))}
          </select>
        </Row>
        <Row label="Time format">
          <Segmented
            name="timeFormat"
            label="Time format"
            value={s.timeFormat}
            onChange={set("timeFormat")}
            options={[
              { value: "12h", label: "1:30 PM" },
              { value: "24h", label: "13:30" },
            ]}
          />
        </Row>
        <Row label="Date format">
          <select
            aria-label="Date format"
            title="Also how quick add reads 3/4"
            value={s.dateFormat}
            onChange={(e) => {
              const v = DATE_FORMATS.find((f) => f === e.target.value);
              if (v) update({ dateFormat: v });
            }}
            className="input w-auto"
          >
            <option value="system">Match system</option>
            <option value="dmy">31/12/2026 (day first)</option>
            <option value="mdy">12/31/2026 (month first)</option>
            <option value="iso">2026-12-31 (year first)</option>
          </select>
        </Row>
        <Row label="Smart parsing in quick add">
          <Toggle checked={s.smartParse} onChange={(v) => update({ smartParse: v })} text="Detect dates, !priority, #tags, ~lists" />
        </Row>
        <Row label="Completed tasks">
          <Toggle checked={s.showCompleted} onChange={(v) => update({ showCompleted: v })} text="Show completed tasks" />
        </Row>
        <Row label="Tasks from shared lists" hint="Which tasks from lists others share with you show in Today, Upcoming, Calendar, stats and reminders. The list itself always shows everything.">
          <select
            aria-label="Tasks from shared lists in my views"
            value={s.sharedTasks.mode}
            onChange={(e) => {
              const m = SHARED_TASKS_MODES.find((x) => x === e.target.value);
              if (m) update({ sharedTasks: { ...s.sharedTasks, mode: m } });
            }}
            className="input w-auto"
          >
            {SHARED_TASKS_MODES.map((m) => (
              <option key={m} value={m}>{SHARED_TASKS_LABEL[m]}</option>
            ))}
          </select>
        </Row>
        <Row label="New task list">
          <select aria-label="Default list for new tasks" value={s.taskDefaults.listId ?? ""} onChange={(e) => update({ taskDefaults: { ...s.taskDefaults, listId: e.target.value || null } })} className="input w-auto">
            <option value="">Inbox</option>
            {Object.values(lists).filter((l) => !l.archived && l.id !== "inbox").sort((a, b) => a.sortOrder - b.sortOrder).map((l) => (
              <option key={l.id} value={l.id}>{l.name}</option>
            ))}
          </select>
        </Row>
        <Row label="New task priority">
          <select aria-label="Default priority for new tasks" value={s.taskDefaults.priority} onChange={(e) => { const p = PRIORITIES.find((x) => x === Number(e.target.value)); if (p !== undefined) update({ taskDefaults: { ...s.taskDefaults, priority: p } }); }} className="input w-auto">
            {[...PRIORITIES].reverse().map((p) => (
              <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>
            ))}
          </select>
        </Row>
        <Row label="New timed task reminder">
          <select aria-label="Default reminder for new timed tasks" value={s.taskDefaults.reminderMin ?? ""} onChange={(e) => update({ taskDefaults: { ...s.taskDefaults, reminderMin: e.target.value === "" ? null : Number(e.target.value) } })} className="input w-auto">
            <option value="">None</option>
            {[0, 5, 10, 15, 30, 60, 120, 1440].map((m) => (
              <option key={m} value={m}>{m === 0 ? "At start" : m >= 1440 ? "1 day before" : m >= 60 ? `${m / 60} h before` : `${m} min before`}</option>
            ))}
          </select>
        </Row>
        {s.templates.length > 0 && (
          <Row label="Templates">
            <ul className="space-y-1">
              {s.templates.map((t) => (
                <li key={t.id} className="flex items-center gap-2">
                  <span className="truncate">{t.name}</span>
                  <button type="button" aria-label={`Delete template ${t.name}`} onClick={() => update({ templates: s.templates.filter((x) => x.id !== t.id) })} className="btn btn-ghost btn-sm icon-btn text-muted hover:text-danger">
                    <Trash2 size={14} />
                  </button>
                </li>
              ))}
            </ul>
          </Row>
        )}
        <Row label="Sample data" hint="A sample week to explore. Removing it takes away exactly what it added.">
          <SampleWeek fill={s.weekFill} />
        </Row>
        <Row label="Closing the window">
          <Toggle checked={s.closeToTray} onChange={(v) => update({ closeToTray: v })} text={`Keep running in the ${trayName}`} />
        </Row>
        <Row label="Launch at login">
          <Toggle checked={s.launchAtStartup} onChange={(v) => update({ launchAtStartup: v })} text={`Start minimized to the ${trayName}`} />
        </Row>
        <Row label="Global quick add">
          <ShortcutInput value={s.quickAddShortcut} onChange={(v) => setShortcut("quickAddShortcut", v)} />
        </Row>
        <Row label="Mini window">
          <ShortcutInput value={s.miniShortcut} onChange={(v) => setShortcut("miniShortcut", v)} />
        </Row>
        <div className="space-y-2">
          <span className="font-semibold">Tags</span>
          <TagsSection />
        </div>
        <VoiceBlock s={s} setShortcut={setShortcut} />
        <Row label="Set up again" hint="The four setup steps: what fills your week, your calendars and your next deadline.">
          <button type="button" className="btn btn-secondary" onClick={reopenSetup}>
            Set up again
          </button>
        </Row>
      </Card>
  );
}
