import { formatTime } from "../../domain/dates";
import { ChevronDown, ChevronLeft, Search, Trash2 } from "lucide-react";
import { type CSSProperties, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { Switch } from "../../components/ui/Switch";
import { Segmented } from "../../components/ui/Segmented";
import { AllDayChoices, AutoPlanSection } from "./AutoPlanSection";
import { LearnRows, StudyRows } from "./LearnStudySection";
import { Row, Toggle } from "./Row";
import { AccountSection } from "./AccountSection";
import { AgentsSection } from "./AgentsSection";
import { CalendarsSection, ChatsSection } from "./ConnectionsSection";
import { AboutSection, DataSection } from "./DataSection";
import { NotificationSection } from "./NotificationSection";
import { SoundsSection } from "./SoundsSection";
import { UpdatesSection } from "./UpdatesSection";
import { VoiceSection } from "./VoiceSection";
import { keyLabel, trayName } from "../../lib/platform";
import { shortcutProblem, shortcutTaken } from "../../lib/os";
import { VOICE_SECTION_ID } from "../../lib/voice";
import { TagsSection } from "./TagsSection";
import { HelpSection } from "../help/HelpSection";
import { HELP_SECTION_ID } from "../help/featureIcons";
import { BackgroundSection, pruneBackgrounds } from "./BackgroundSection";
import { LayoutPicker } from "./LayoutPicker";
import { ACCENTS, type AccentId } from "../../domain/color";
import { fillSwitchNote, followsFill, planningHours, planningHoursLabel, sampleWeekLabel, WEEK_FILL_LABEL, WEEK_FILLS, type WeekFill } from "../../domain/weekFill";
import { hasSampleData, loadSampleData, removeSampleData } from "../../lib/sampleData";
import { useSettings } from "../../stores/settings";
import { reopenSetup } from "../onboarding/Onboarding";
import { DATE_FORMATS, PRIORITIES, PRIORITY_LABEL, SCALE_MAX, SCALE_MIN, SCALE_STEP, type Settings, type ViewId } from "../../domain/types";
import { saveWorkspace } from "../../db/repo";
import { hydrate, useData } from "../../stores/data";
import { hydrateFocus, saveSessions } from "../../stores/focus";
import { hydrateHabits, saveHabitData } from "../../stores/habits";
import { openSettingsPage, useSettingsPage } from "../../stores/settings";
import { discardDraft, draftIsDirty, saveDraft, useSettingsDraft } from "../../stores/settingsDraft";
import { askSave, go, setLeaveGuard, toast, useUi } from "../../stores/ui";
import { HOME_NAV, MODULE_NAV, SMART_LIST_NAV } from "../shell/nav";

/** One page's rows (mock 31): no card, each child a row with a hairline under it. */
function Card({ children }: { children: ReactNode }) {
  return <div className="[&>*]:border-b [&>*]:border-bg [&>*]:py-[14px]">{children}</div>;
}

const SubHead = ({ children }: { children: ReactNode }) => <h2 className="t-label mt-6 text-muted">{children}</h2>;

function AccentPicker({ value, onChange }: { value: AccentId; onChange: (id: AccentId) => void }) {
  const swatch = "size-[22px] rounded-full swatch";
  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Accent color">
      {ACCENTS.map((p) => (
        <button
          key={p.id}
          type="button"
          title={p.name}
          aria-label={p.name}
          aria-pressed={p.id === value}
          onClick={() => onChange(p.id)}
          className={swatch}
          style={{ "--sw": p.light, "--sw-d": p.dark } as CSSProperties}
        >
        </button>
      ))}
    </div>
  );
}


/** Click, then press a combination (Ctrl/Alt plus a key) to record it. */
function ShortcutInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [recording, setRecording] = useState(false);
  const label = keyLabel(value.replace("CommandOrControl", "Ctrl").split("+").join(" + "));
  return (
    <button
      type="button"
      onClick={() => setRecording(true)}
      onBlur={() => setRecording(false)}
      onKeyDown={(e) => {
        if (!recording) return;
        e.preventDefault();
        if (e.key === "Escape") return setRecording(false);
        if (["Control", "Shift", "Alt", "Meta"].includes(e.key)) return;
        if (!e.ctrlKey && !e.altKey && !e.metaKey) return;
        const key = e.code.startsWith("Key") ? e.code.slice(3) : e.code.startsWith("Digit") ? e.code.slice(5) : e.code;
        const accel = [e.ctrlKey || e.metaKey ? "CommandOrControl" : "", e.altKey ? "Alt" : "", e.shiftKey ? "Shift" : "", key].filter(Boolean).join("+");
        const problem = shortcutProblem(accel);
        if (problem) toast(problem);
        else onChange(accel);
        setRecording(false);
      }}
      className={`btn min-w-40 tabular-nums ${recording ? "border-accent-text bg-accent-soft text-fg" : "btn-secondary"}`}
    >
      {recording ? "Press keys…" : label}
    </button>
  );
}

const DEFAULT_VIEWS: { id: ViewId; label: string }[] = [HOME_NAV, ...SMART_LIST_NAV, ...MODULE_NAV].filter((n) => n.id !== "trash");

type Page = { id: string; title: string };
const PAGES: Page[] = [
  { id: "settings-general", title: "General" },
  { id: "settings-planning", title: "Planning" },
  { id: "settings-calendars", title: "Calendars" },
  { id: "settings-appearance", title: "Appearance" },
  { id: "settings-notifications", title: "Notifications" },
  { id: "settings-friends", title: "Friends and sharing" },
  { id: "settings-agents", title: "Agents" },
  { id: "settings-data", title: "Data" },
  { id: "settings-account", title: "Account" },
  { id: HELP_SECTION_ID, title: "Help" },
];
/** Page ids from before the regrouping (and the voice link in other files) land on the page that now holds them. */
const ALIAS: Record<string, string> = { "settings-connections": "settings-calendars", [VOICE_SECTION_ID]: "settings-general", "settings-about": HELP_SECTION_ID, "settings-developer": "settings-data" };
const pageFor = (id: string | null) => PAGES.find((p) => p.id === (id && (ALIAS[id] ?? id))) ?? null;

/** Searchable settings: [page, label as shown on that page]. The label is found in the page text to scroll to it. */
const INDEX: [string, string][] = [
  ["settings-general", "What fills your week"], ["settings-general", "Planning hours"], ["settings-general", "Open to"], ["settings-general", "Week starts on"], ["settings-general", "Time format"], ["settings-general", "Date format"], ["settings-general", "Sample data"], ["settings-general", "Smart parsing in quick add"],
  ["settings-general", "Closing the window"], ["settings-general", "Launch at login"], ["settings-general", "Global quick add"], ["settings-general", "Mini window"], ["settings-general", "Tags"],
  ["settings-general", "New task list"], ["settings-general", "New task priority"], ["settings-general", "New timed task reminder"], ["settings-general", "Templates"], ["settings-general", "Set up again"],
  ["settings-general", "Voice model"], ["settings-general", "Microphone"], ["settings-general", "Push to talk"],
  ["settings-appearance", "Theme"], ["settings-appearance", "High contrast"], ["settings-appearance", "Accent"], ["settings-appearance", "Layout"], ["settings-appearance", "Task list background"], ["settings-appearance", "Sidebar position"], ["settings-appearance", "Animations"],
  ["settings-appearance", "Density"], ["settings-appearance", "Scale"],
  ["settings-notifications", "Task reminders"], ["settings-notifications", "When things start"], ["settings-notifications", "Habit reminders"],
  ["settings-notifications", "Daily summary"], ["settings-notifications", "Streak at risk"], ["settings-notifications", "Start focus at time blocks"], ["settings-notifications", "Focus timer"], ["settings-notifications", "Style"], ["settings-notifications", "Popup position"], ["settings-notifications", "Chime"],
  ["settings-notifications", "Timer sounds"], ["settings-notifications", "Volume"],
  ["settings-planning", "Auto-plan"], ["settings-planning", "Plan late tasks"], ["settings-planning", "Most planned per day"], ["settings-planning", "All-day events"], ["settings-planning", "Learn from my finished tasks"], ["settings-planning", "Study session length"], ["settings-planning", "Most study per day"],
  ["settings-account", "Sync now"], ["settings-account", "Sign out"],
  ["settings-calendars", "Google Calendar"], ["settings-calendars", "Outlook"], ["settings-calendars", "Calendar links"],
  ["settings-agents", "Agents"], ["settings-agents", "Add an agent on this computer"], ["settings-agents", "Link a chat"], ["settings-agents", "Linked chats"], ["settings-agents", "Webhook"],
  ["settings-friends", "Friends"],
  ["settings-data", "Export backup"], ["settings-data", "Restore from backup"], ["settings-data", "Import calendar"],
  [HELP_SECTION_ID, "Check at launch"], [HELP_SECTION_ID, "Check now"],
];

/** The row whose label is `label`: the smallest element starting with that text, and the flex row around it. */
function findRow(root: HTMLElement, label: string): HTMLElement | null {
  const want = label.toLowerCase();
  const hit = [...root.querySelectorAll<HTMLElement>("span, div, button")].find((el) => el.children.length <= 1 && (el.textContent ?? "").trim().toLowerCase().startsWith(want) && (el.textContent ?? "").trim().length < want.length + 24);
  return hit ? (hit.closest<HTMLElement>("div.flex") ?? hit) : null;
}

/** "What fills your week" (D385): the answer, its switched note with Undo, and the planning hours that follow it. Applies at once, like Undo. */
function WeekFillBlock({ s, update }: { s: Settings; update: (p: Partial<Settings>) => void }) {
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
function SampleWeek({ fill }: { fill: WeekFill | null }) {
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

/** Voice (D81) lives under General now: the model, the microphone and push to talk. */
function VoiceBlock({ s, setShortcut }: { s: Settings; setShortcut: (which: "voiceShortcut", v: string) => void }) {
  return (
    <div className="space-y-3">
      <VoiceSection />
      <Row label="Push to talk">
        <ShortcutInput value={s.voiceShortcut} onChange={(v) => setShortcut("voiceShortcut", v)} />
      </Row>
      <p className="text-[length:var(--fs-sm)] text-muted">Hold the shortcut, say a task, let go, then press Enter. Or say “start focus”, “stop focus”, “open today”, “show matrix”, “show completed” or “open calendar”.</p>
    </div>
  );
}

const saveAll = () => (saveDraft(), void pruneBackgrounds());
const discardAll = () => (discardDraft(), void pruneBackgrounds());

export function SettingsView() {
  const { draft: s, update, dirty } = useSettingsDraft();
  const setShortcut = (which: "quickAddShortcut" | "voiceShortcut" | "miniShortcut", v: string) => {
    const taken = shortcutTaken(v, which, s);
    if (taken) toast(taken);
    else update({ [which]: v });
  };
  const lists = useData((st) => st.lists);
  const set = <K extends keyof Settings>(key: K) => (value: Settings[K]) => update({ [key]: value });

  const page = useSettingsPage((st) => st.page);
  const [query, setQuery] = useState("");
  /** The label a search result led to; scrolled to and marked once its page is on screen. */
  const [target, setTarget] = useState<string | null>(null);
  const pane = useRef<HTMLDivElement>(null);
  const current = pageFor(page);
  const shown = current ?? PAGES[0];
  const open = (id: string | null, label: string | null = null) => (openSettingsPage(id && (pageFor(id)?.id ?? id)), setTarget(label), setQuery(""));

  // Leaving Settings returns to the category list next time. (Not on a React dev remount: the view is still Settings then.)
  useEffect(() => () => (useUi.getState().view !== "settings" ? openSettingsPage(null) : undefined), []);
  // Leaving with unsaved changes asks first (D232); `go` waits for the answer.
  useEffect(() => {
    setLeaveGuard(async () => {
      if (!draftIsDirty()) return true;
      const r = await askSave();
      if (r === "save") saveAll();
      else if (r === "discard") discardAll();
      return r !== "stay";
    });
    return () => (setLeaveGuard(null), discardDraft());
  }, []);
  // Escape or Alt+Left go back (D202). Escape inside a field that handled it (the shortcut recorder) stays there.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || !(e.key === "Escape" || (e.altKey && e.key === "ArrowLeft"))) return;
      if (query) return setQuery("");
      if (current) (e.preventDefault(), open(null));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  useEffect(() => {
    const root = pane.current;
    if (!root) return;
    const row = target ? findRow(root, target) : null;
    if (!row) return void root.scrollTo({ top: 0 });
    row.scrollIntoView({ block: "center" });
    row.classList.add("settings-hit");
    const t = setTimeout(() => row.classList.remove("settings-hit"), 1800);
    return () => (clearTimeout(t), row.classList.remove("settings-hit"));
  }, [page, target]);

  const q = query.trim().toLowerCase();
  const pageOf = (id: string) => pageFor(id);
  const results = q
    ? [
        ...PAGES.filter((p) => p.title.toLowerCase().includes(q)).map((p) => ({ page: p.id, label: p.title, jump: null as string | null })),
        ...INDEX.filter(([id, label]) => label.toLowerCase().includes(q) && pageOf(id)).map(([id, label]) => ({ page: id, label, jump: label })),
      ]
    : [];

  const bodies: Record<string, ReactNode> = {
    "settings-general": (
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
    ),
    "settings-appearance": (
      <Card>
        <Row label="Theme">
          <Segmented
            name="theme"
            label="Theme"
            value={s.theme}
            onChange={set("theme")}
            options={[
              { value: "light", label: "Light" },
              { value: "dark", label: "Dark" },
              { value: "system", label: "System" },
            ]}
          />
        </Row>
        <Row label="High contrast">
          <Segmented
            name="contrast"
            label="High contrast"
            value={s.contrast}
            onChange={set("contrast")}
            options={[
              { value: "system", label: "System" },
              { value: "normal", label: "Off" },
              { value: "high", label: "On" },
            ]}
          />
        </Row>
        <Row label="Accent">
          <AccentPicker value={s.accent} onChange={set("accent")} />
        </Row>
        <div className="space-y-3">
          <span className="block font-medium">Layout</span>
          <LayoutPicker />
        </div>
        {s.layout === "bar" && (
          <Row label="Floating bar">
            <Switch checked={s.barStyle === "floating"} onChange={(v) => update({ barStyle: v ? "floating" : "flat" })} label="Floating bar" />
          </Row>
        )}
        <BackgroundSection />
        {s.layout === "sidebar" && (
          <Row label="Sidebar position">
            <Segmented
              name="sidebarSide"
              label="Sidebar position"
              value={s.sidebarSide}
              onChange={set("sidebarSide")}
              options={[
                { value: "left", label: "Left" },
                { value: "right", label: "Right" },
              ]}
            />
          </Row>
        )}
        <Row label="Open tasks in">
          <Segmented
            name="taskOpen"
            label="Open tasks in"
            value={s.taskOpen}
            onChange={set("taskOpen")}
            options={[
              { value: "side", label: "Side panel" },
              { value: "center", label: "Centered window" },
            ]}
          />
        </Row>
        <Row label="Animations">
          <Segmented
            name="motion"
            label="Animations"
            value={s.motion}
            onChange={set("motion")}
            options={[
              { value: "system", label: "System" },
              { value: "on", label: "On" },
              { value: "off", label: "Off" },
            ]}
          />
        </Row>
        <Row label="Density">
          <Segmented
            name="density"
            label="Density"
            value={s.density}
            onChange={set("density")}
            options={[
              { value: "comfortable", label: "Comfortable" },
              { value: "compact", label: "Compact" },
            ]}
          />
        </Row>
        <Row label="Scale">
          <div className="flex items-center gap-3">
            <input
              type="range"
              min={SCALE_MIN}
              max={SCALE_MAX}
              step={SCALE_STEP}
              value={s.scale}
              aria-label="Scale"
              aria-valuetext={`${Math.round(s.scale * 100)}%`}
              onChange={(e) => set("scale")(Number(e.target.value))}
              className="w-48 accent-[var(--accent)]"
            />
            <span className="w-10 text-right tabular-nums">{Math.round(s.scale * 100)}%</span>
          </div>
        </Row>
      </Card>
    ),
    "settings-notifications": (
      <Card>
        <NotificationSection />
        <SoundsSection />
      </Card>
    ),
    "settings-planning": (
      <>
        <Card>
          <AutoPlanSection s={s} update={update} />
        </Card>
        <SubHead>All-day events</SubHead>
        <Card>
          <AllDayChoices s={s} update={update} />
        </Card>
        <SubHead>Learned durations</SubHead>
        <Card>
          <LearnRows s={s} update={update} />
        </Card>
        <SubHead>Study</SubHead>
        <Card>
          <StudyRows s={s} update={update} />
        </Card>
      </>
    ),
    "settings-calendars": (
      <div className="space-y-5 py-4">
        <CalendarsSection />
      </div>
    ),
    "settings-friends": (
      <div className="space-y-4 py-4">
        <p className="text-fg-2">Friends see nothing of yours unless you share it. Share a whole list, or send a single task. Friends and shared lists need a free account, which also syncs your devices.</p>
        <button type="button" className="btn btn-secondary" onClick={() => go("friends")}>
          Open Friends
        </button>
      </div>
    ),
    "settings-agents": (
      <div className="space-y-5 py-4">
        <AgentsSection />
        <ChatsSection />
      </div>
    ),
    "settings-account": (
      <div className="py-4">
        <AccountSection />
      </div>
    ),
    "settings-data": (
      <div className="space-y-5 py-4">
        <DataSection />
        {import.meta.env.DEV && (
          <Row label="Developer sample data">
            <button
              type="button"
              onClick={async () => {
                const seed = await import("../../dev/seed");
                const ws = seed.sampleWorkspace();
                await saveWorkspace(ws);
                await saveHabitData(seed.sampleHabits());
                await saveSessions(seed.sampleFocus(ws.tasks));
                await Promise.all([hydrate(), hydrateHabits(), hydrateFocus()]);
                toast("Sample data loaded");
              }}
              className="btn btn-secondary"
            >
              Load sample data
            </button>
          </Row>
        )}
      </div>
    ),
    [HELP_SECTION_ID]: (
      <div className="space-y-6 py-4">
        <HelpSection />
        <UpdatesSection />
        <AboutSection />
      </div>
    ),
  };

  return (
    <div className="relative h-full min-h-0">
      <div className="flex h-full min-h-0">
        <nav aria-label="Settings" className={`w-[212px] shrink-0 flex-col gap-0.5 overflow-y-auto border-r border-bg px-3 py-[26px] ${current ? "max-[719px]:hidden" : "max-[719px]:w-full max-[719px]:border-r-0"} flex`}>
          <h1 className="px-2.5 pb-3.5 text-[18px] font-[650] tracking-[-0.02em]">Settings</h1>
          <label className="relative mb-2 block">
            <Search size={14} aria-hidden className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted" />
            <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search settings" aria-label="Search settings" className="input pl-8" />
          </label>
          {PAGES.map((p) => (
            <button key={p.id} type="button" onClick={() => open(p.id)} aria-current={!q && p.id === shown.id ? "page" : undefined} className="nav-item max-[719px]:h-11">
              {p.title}
            </button>
          ))}
        </nav>
        <div ref={pane} className={`min-w-0 flex-1 overflow-y-auto ${current || q ? "" : "max-[719px]:hidden"}`}>
          {/* Keyed by page, so each one slides in from the side it comes from (D208). */}
          <div key={q ? "search" : shown.id} data-dir="fwd" className="anim-page flex max-w-[700px] flex-col px-[var(--gutter)] py-[26px] min-[720px]:px-11">
            {q ? (
              <>
                <h2 className="t-title mb-2.5">Search</h2>
                {results.length ? (
                  <ul>
                    {results.map((r) => (
                      <li key={`${r.page}:${r.label}`}>
                        <button type="button" onClick={() => open(r.page, r.jump)} className="flex h-11 w-full items-center justify-between gap-3 border-b border-bg text-left hover:bg-surface-2">
                          <span className="truncate font-medium">{r.label}</span>
                          {r.jump && <span className="shrink-0 text-[length:var(--fs-sm)] text-muted">{pageOf(r.page)?.title}</span>}
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="py-6 text-muted">No settings match “{query.trim()}”.</p>
                )}
              </>
            ) : (
              <>
                <button type="button" onClick={() => open(null)} className="btn btn-ghost -ml-2 mb-2 w-fit self-start text-accent-text min-[720px]:hidden">
                  <ChevronLeft size={16} aria-hidden /> Settings
                </button>
                <h2 className="t-title mb-2.5">{shown.title}</h2>
                {bodies[shown.id]}
              </>
            )}
          </div>
        </div>
      </div>
    {dirty && (
      <div role="status" className="layer absolute inset-x-0 bottom-4 z-20 mx-auto flex w-fit max-w-[calc(100%-32px)] items-center gap-3 rounded-card py-2 pl-4 pr-2 shadow-float">
        <span className="font-medium">Unsaved changes</span>
        <button type="button" className="btn btn-ghost" onClick={discardAll}>
          Discard
        </button>
        <button type="button" className="btn btn-primary" onClick={saveAll}>
          Save
        </button>
      </div>
    )}
    </div>
  );
}
