import { formatTime } from "../../domain/dates";
import { CalendarClock, Trash2, Bell, ChevronLeft, ChevronRight, CircleUser, Database, Info, LifeBuoy, type LucideIcon, Mic, Palette, Plug, Search, Settings2, Wrench } from "lucide-react";
import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from "react";
import { PageHead } from "../../components/ui/PageHead";
import { Switch } from "../../components/ui/Switch";
import { Segmented } from "../../components/ui/Segmented";
import { AllDayChoices, AutoPlanSection } from "./AutoPlanSection";
import { LearnRows, StudyRows } from "./LearnStudySection";
import { Row, Toggle } from "./Row";
import { AccountSection } from "./AccountSection";
import { ConnectionsSection } from "./ConnectionsSection";
import { AboutSection, DataSection } from "./DataSection";
import { NotificationSection } from "./NotificationSection";
import { SoundsSection } from "./SoundsSection";
import { SubscriptionsPanel } from "./SubscriptionsPanel";
import { UpdatesSection } from "./UpdatesSection";
import { AgentsPanel } from "./AgentsPanel";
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
import { SampleDataButton } from "../help/SampleDataButton";
import { DATE_FORMATS, PRIORITIES, PRIORITY_LABEL, SCALE_MAX, SCALE_MIN, SCALE_STEP, type Priority, type Settings, type ViewId } from "../../domain/types";
import { saveWorkspace } from "../../db/repo";
import { hydrate, useData } from "../../stores/data";
import { hydrateFocus, saveSessions } from "../../stores/focus";
import { hydrateHabits, saveHabitData } from "../../stores/habits";
import { openSettingsPage, useSettingsPage } from "../../stores/settings";
import { discardDraft, draftIsDirty, saveDraft, useSettingsDraft } from "../../stores/settingsDraft";
import { askSave, setLeaveGuard, toast, useUi } from "../../stores/ui";
import { HOME_NAV, MODULE_NAV, SMART_LIST_NAV } from "../shell/nav";

/** One bordered card per page (D198); each direct child is a row with a hairline above it. */
function Card({ children }: { children: ReactNode }) {
  return <div className="overflow-hidden rounded-card border border-border bg-surface [&>*]:px-3.5 [&>*]:py-3 [&>*+*]:border-t [&>*+*]:border-border">{children}</div>;
}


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

type Page = { id: string; title: string; icon: LucideIcon };
const PAGES: Page[] = [
  { id: "settings-account", title: "Account", icon: CircleUser },
  { id: "settings-connections", title: "Connections", icon: Plug },
  { id: "settings-general", title: "General", icon: Settings2 },
  { id: "settings-appearance", title: "Appearance", icon: Palette },
  { id: "settings-notifications", title: "Notifications & sounds", icon: Bell },
  { id: "settings-planning", title: "Planning", icon: CalendarClock },
  { id: VOICE_SECTION_ID, title: "Voice", icon: Mic },
  { id: "settings-data", title: "Data", icon: Database },
  { id: HELP_SECTION_ID, title: "Help", icon: LifeBuoy },
  { id: "settings-about", title: "About & updates", icon: Info },
  ...(import.meta.env.DEV ? [{ id: "settings-developer", title: "Developer", icon: Wrench }] : []),
];
/** Pages the list shows together, like the groups on a phone's settings screen. */
const GROUPS = [["settings-account", "settings-connections"], ["settings-general", "settings-appearance", "settings-notifications", "settings-planning"], [VOICE_SECTION_ID, "settings-data"], [HELP_SECTION_ID, "settings-about"], ["settings-developer"]];

/** Searchable settings: [page, label as shown on that page]. The label is found in the page text to scroll to it. */
const INDEX: [string, string][] = [
  ["settings-general", "Start view"], ["settings-general", "Week starts on"], ["settings-general", "Time format"], ["settings-general", "Date format"], ["settings-general", "Sample data"], ["settings-general", "Smart parsing in quick add"],
  ["settings-general", "Closing the window"], ["settings-general", "Launch at login"], ["settings-general", "Global quick add"], ["settings-general", "Mini window"], ["settings-general", "Tags"],
  ["settings-general", "New task list"], ["settings-general", "New task priority"], ["settings-general", "New timed task reminder"], ["settings-general", "Templates"],
  ["settings-appearance", "Theme"], ["settings-appearance", "High contrast"], ["settings-appearance", "Accent"], ["settings-appearance", "Layout"], ["settings-appearance", "Task list background"], ["settings-appearance", "Sidebar position"], ["settings-appearance", "Animations"],
  ["settings-appearance", "Density"], ["settings-appearance", "Scale"],
  ["settings-notifications", "Notifications"], ["settings-notifications", "Task reminders"], ["settings-notifications", "When things start"], ["settings-notifications", "Habit reminders"],
  ["settings-notifications", "Daily summary"], ["settings-notifications", "Streak at risk"], ["settings-notifications", "Start focus at time blocks"], ["settings-notifications", "Focus timer"], ["settings-notifications", "Style"], ["settings-notifications", "Popup position"], ["settings-notifications", "Chime"],
  ["settings-notifications", "Timer sounds"], ["settings-notifications", "Volume"],
  ["settings-planning", "Auto-plan"], ["settings-planning", "Plan late tasks"], ["settings-planning", "Most planned per day"], ["settings-planning", "All-day events"], ["settings-planning", "Learn from my finished tasks"], ["settings-planning", "Study session length"], ["settings-planning", "Most study per day"],
  [VOICE_SECTION_ID, "Voice model"], [VOICE_SECTION_ID, "Microphone"], [VOICE_SECTION_ID, "Push to talk"],
  ["settings-account", "Sync now"], ["settings-account", "Sign out"],
  ["settings-connections", "Link a chat"], ["settings-connections", "Linked chats"], ["settings-connections", "Webhook"],
  ["settings-data", "Export backup"], ["settings-data", "Restore from backup"], ["settings-data", "Import calendar"],
  ["settings-about", "Check at launch"], ["settings-about", "Check now"],
];

/** The row whose label is `label`: the smallest element starting with that text, and the flex row around it. */
function findRow(root: HTMLElement, label: string): HTMLElement | null {
  const want = label.toLowerCase();
  const hit = [...root.querySelectorAll<HTMLElement>("span, div, button")].find((el) => el.children.length <= 1 && (el.textContent ?? "").trim().toLowerCase().startsWith(want) && (el.textContent ?? "").trim().length < want.length + 24);
  return hit ? (hit.closest<HTMLElement>("div.flex") ?? hit) : null;
}

function Group({ children }: { children: ReactNode }) {
  return <ul className="overflow-hidden rounded-card border border-border bg-surface [&>li+li]:border-t [&>li+li]:border-border">{children}</ul>;
}

function PageRow({ icon: Icon, title, hint, onClick }: { icon: LucideIcon; title: string; hint?: string; onClick: () => void }) {
  return (
    <li>
      <button type="button" onClick={onClick} className="flex h-[var(--row)] w-full items-center gap-3 px-3.5 text-left hover:bg-surface-2">
        <span className="grid size-[1.625rem] shrink-0 place-items-center rounded-control bg-accent-soft text-accent-text">
          <Icon size={16} strokeWidth={1.75} />
        </span>
        <span className="min-w-0 flex-1 truncate font-medium">{title}</span>
        {hint && <span className="shrink-0 truncate text-[length:var(--fs-sm)] text-muted">{hint}</span>}
        <ChevronRight size={16} className="shrink-0 text-muted" aria-hidden />
      </button>
    </li>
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
  const current = PAGES.find((p) => p.id === page) ?? null;
  const open = (id: string | null, label: string | null = null) => (openSettingsPage(id), setTarget(label), setQuery(""));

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
    const row = target && current ? findRow(root, target) : null;
    if (!row) return void root.scrollTo({ top: 0 });
    row.scrollIntoView({ block: "center" });
    row.classList.add("settings-hit");
    const t = setTimeout(() => row.classList.remove("settings-hit"), 1800);
    return () => (clearTimeout(t), row.classList.remove("settings-hit"));
  }, [page, target]);

  const q = query.trim().toLowerCase();
  const pageOf = (id: string) => PAGES.find((p) => p.id === id);
  const results = q
    ? [
        ...PAGES.filter((p) => p.title.toLowerCase().includes(q)).map((p) => ({ page: p.id, label: p.title, jump: null as string | null })),
        ...INDEX.filter(([id, label]) => label.toLowerCase().includes(q) && pageOf(id)).map(([id, label]) => ({ page: id, label, jump: label })),
      ]
    : [];

  const bodies: Record<string, ReactNode> = {
    "settings-general": (
      <Card>
        <Row label="Open to">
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
        <Row label="Week starts on">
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
          <select aria-label="Default priority for new tasks" value={s.taskDefaults.priority} onChange={(e) => update({ taskDefaults: { ...s.taskDefaults, priority: Number(e.target.value) as Priority } })} className="input w-auto">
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
        <Row label="Sample data">
          <SampleDataButton />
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
          <span className="font-medium">Tags</span>
          <TagsSection />
        </div>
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
    [VOICE_SECTION_ID]: (
      <Card>
        <VoiceSection />
        <Row label="Push to talk">
          <ShortcutInput value={s.voiceShortcut} onChange={(v) => setShortcut("voiceShortcut", v)} />
        </Row>
        <p className="text-[length:var(--fs-sm)] text-muted">Hold the shortcut, say a task, let go, then press Enter. Or say “start focus”, “stop focus”, “open today”, “show matrix”, “show completed” or “open calendar”.</p>
      </Card>
    ),
    "settings-planning": (
      <>
        <Card>
          <AutoPlanSection s={s} update={update} />
        </Card>
        <h2 className="t-label -mb-2 text-muted">All-day events</h2>
        <Card>
          <AllDayChoices s={s} update={update} />
        </Card>
        <h2 className="t-label -mb-2 text-muted">Learned durations</h2>
        <Card>
          <LearnRows s={s} update={update} />
        </Card>
        <h2 className="t-label -mb-2 text-muted">Study</h2>
        <Card>
          <StudyRows s={s} update={update} />
        </Card>
      </>
    ),
    "settings-account": (
      <Card>
        <AccountSection />
      </Card>
    ),
    "settings-connections": (
      <Card>
        <ConnectionsSection />
      </Card>
    ),
    "settings-data": (
      <Card>
        <DataSection />
        {/* Track C moves this to Connections (D258) */}
        <div className="mt-5 space-y-2 border-t border-border pt-4">
          <span className="font-medium">Calendar subscriptions</span>
          <SubscriptionsPanel />
        </div>
        <div className="mt-5 space-y-2 border-t border-border pt-4">
          <span className="font-medium">AI agents</span>
          <AgentsPanel />
        </div>
      </Card>
    ),
    [HELP_SECTION_ID]: (
      <Card>
        <HelpSection />
      </Card>
    ),
    "settings-about": (
      <Card>
        <UpdatesSection />
        <AboutSection />
      </Card>
    ),
    "settings-developer": (
      <Card>
        <Row label="Sample data">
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
      </Card>
    ),
  };

  return (
    <div className="relative h-full min-h-0">
    <div ref={pane} className="h-full min-h-0 overflow-y-auto">
      {/* Keyed by page, so each one slides in from the side it comes from (D208). */}
      <div key={current?.id ?? "home"} data-dir={current ? "fwd" : "back"} className="anim-page mx-auto flex max-w-[640px] flex-col gap-5 px-[var(--gutter)] py-8">
        {current ? (
          <>
            <button type="button" onClick={() => open(null)} className="btn btn-ghost -ml-2 w-fit self-start text-accent-text">
              <ChevronLeft size={16} aria-hidden /> Settings
            </button>
            <PageHead title={current.title} />
            {bodies[current.id]}
          </>
        ) : (
          <>
            <PageHead title="Settings" />
            <label className="relative block">
              <Search size={16} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
              <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search settings" aria-label="Search settings" className="input pl-9" />
            </label>
            {q ? (
              results.length ? (
                <Group>
                  {results.map((r) => (
                    <PageRow key={`${r.page}:${r.label}`} icon={pageOf(r.page)?.icon ?? Settings2} title={r.label} hint={r.jump ? pageOf(r.page)?.title : undefined} onClick={() => open(r.page, r.jump)} />
                  ))}
                </Group>
              ) : (
                <p className="py-6 text-center text-muted">No settings match “{query.trim()}”.</p>
              )
            ) : (
              GROUPS.map((ids) => {
                const pages = ids.flatMap((id) => PAGES.filter((p) => p.id === id));
                return (
                  pages.length > 0 && (
                    <Group key={ids[0]}>
                      {pages.map((p) => (
                        <PageRow key={p.id} icon={p.icon} title={p.title} onClick={() => open(p.id)} />
                      ))}
                    </Group>
                  )
                );
              })
            )}
          </>
        )}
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
