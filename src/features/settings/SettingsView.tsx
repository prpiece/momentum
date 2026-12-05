import { ChevronLeft, Search } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { AccountSection } from "./AccountSection";
import { AgentsSection } from "./AgentsSection";
import { CalendarsSection, ChatsSection } from "./ConnectionsSection";
import { AboutSection } from "./DataSection";
import { ANALYTICS_EVENT_LABELS } from "../../domain/analytics";
import { setConsent } from "../../stores/analytics";
import { NotificationSection } from "./NotificationSection";
import { SoundsSection } from "./SoundsSection";
import { UpdatesSection } from "./UpdatesSection";
import { shortcutTaken } from "../../lib/os";
import { VOICE_SECTION_ID } from "../../lib/voice";
import { HelpSection } from "../help/HelpSection";
import { HELP_SECTION_ID } from "../help/featureIcons";
import { pruneBackgrounds } from "./BackgroundSection";
import { type Settings } from "../../domain/types";
import { openSettingsPage, useSettingsPage } from "../../stores/settings";
import { discardDraft, draftIsDirty, saveDraft, useSettingsDraft } from "../../stores/settingsDraft";
import { askSave, go, setLeaveGuard, toast, useUi } from "../../stores/ui";
import { Card } from "./SettingsCard";
import { Row } from "./Row";
import { Switch } from "../../components/ui/Switch";
import { GeneralPage } from "./GeneralPage";
import { AppearancePage } from "./AppearancePage";
import { PlanningPage } from "./PlanningPage";
import { DataPage } from "./DataPage";

/** `dev`: shown only with Developer mode on (Help page). */
type Page = { id: string; title: string; dev?: boolean };
const PAGES: Page[] = [
  { id: "settings-general", title: "General" },
  { id: "settings-planning", title: "Planning" },
  { id: "settings-calendars", title: "Calendars" },
  { id: "settings-appearance", title: "Appearance" },
  { id: "settings-notifications", title: "Notifications" },
  { id: "settings-friends", title: "Friends and sharing" },
  { id: "settings-agents", title: "Agents", dev: true },
  { id: "settings-data", title: "Data" },
  { id: "settings-account", title: "Account" },
  { id: "settings-updates", title: "Updates" },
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
  ["settings-agents", "Agents"], ["settings-agents", "Add an agent on this computer"], ["settings-agents", "Webhook"],
  ["settings-friends", "Friends"],
  ["settings-data", "Export backup"], ["settings-data", "Restore from backup"], ["settings-data", "Import calendar"],
  ["settings-updates", "Check at launch"], ["settings-updates", "Check now"], [HELP_SECTION_ID, "Developer mode"],
];

/** The row whose label is `label`: the smallest element starting with that text, and the flex row around it. */
function findRow(root: HTMLElement, label: string): HTMLElement | null {
  const want = label.toLowerCase();
  const hit = [...root.querySelectorAll<HTMLElement>("span, div, button")].find((el) => el.children.length <= 1 && (el.textContent ?? "").trim().toLowerCase().startsWith(want) && (el.textContent ?? "").trim().length < want.length + 24);
  return hit ? (hit.closest<HTMLElement>("div.flex") ?? hit) : null;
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
      if (current) (e.preventDefault(), openSettingsPage(null), setTarget(null), setQuery(""));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [query, current]);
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
  const pages = PAGES.filter((p) => !p.dev || s.developerMode || p.id === current?.id);
  const pageOf = (id: string) => pageFor(id);
  const results = q
    ? [
        ...pages.filter((p) => p.title.toLowerCase().includes(q)).map((p) => ({ page: p.id, label: p.title, jump: null as string | null })),
        ...INDEX.filter(([id, label]) => label.toLowerCase().includes(q) && pages.some((p) => p.id === pageOf(id)?.id)).map(([id, label]) => ({ page: id, label, jump: label })),
      ]
    : [];

  const bodies: Record<string, ReactNode> = {
    "settings-general": <GeneralPage s={s} update={update} set={set} setShortcut={setShortcut} open={open} />,
    "settings-appearance": <AppearancePage s={s} update={update} set={set} />,
    "settings-notifications": (
      <Card>
        <NotificationSection />
        <SoundsSection />
      </Card>
    ),
    "settings-planning": <PlanningPage s={s} update={update} />,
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
    "settings-data": <DataPage />,
    "settings-updates": (
      <div className="py-4">
        <UpdatesSection />
      </div>
    ),
    [HELP_SECTION_ID]: (
      <div className="space-y-6 py-4">
        <HelpSection />
        <AboutSection />
        <Row label="Share anonymous usage counts" hint={`Off unless you turn it on. Sends only these, once each, to PostHog in the EU with a random id: ${Object.values(ANALYTICS_EVENT_LABELS).join("; ")}. Never task, list or calendar names.`}>
          <Switch checked={s.analytics.consent === "granted"} onChange={setConsent} label="Share anonymous usage counts" />
        </Row>
        <Row label="Developer mode" hint="Shows advanced settings, such as connecting AI agents.">
          <Switch checked={s.developerMode} onChange={set("developerMode")} label="Developer mode" />
        </Row>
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
          {pages.map((p) => (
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
