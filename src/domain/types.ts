import type { Analytics } from "./analytics";
import type { AllDay, AutoPlanSettings } from "./autoPlan";
import type { WeekFill } from "./weekFill";
import type { Study, StudyPrefs } from "./study";
import type { AccentId, QuadrantColor } from "./color";
import type { GettingStarted } from "./features";
import type { ChangeLog } from "./changeHistory";
import type { LearnSettings } from "./learnDurations";

/** Local calendar date, `YYYY-MM-DD`. Never converted to an instant. */
export type LocalDate = string;
/** UTC instant, ISO 8601 (`Date.prototype.toISOString`). */
export type Instant = string;

/** Finished tasks show in each view with Show completed, and the `done` search keyword finds them all (D165). */
export const SMART_LISTS = ["inbox", "today", "upcoming", "someday", "waiting"] as const;
export type SmartListId = (typeof SMART_LISTS)[number];

export const MODULE_VIEWS = ["home", "calendar", "habits", "focus", "progress", "friends", "trash", "review", "logbook", "activity", "settings"] as const;
export type ModuleView = (typeof MODULE_VIEWS)[number];

/** Every top-level screen. */
export type ViewId = SmartListId | ModuleView | `list:${string}` | `tag:${string}` | `filter:${string}`;

/** A filter query pinned to the sidebar (D51). */
export type SavedFilter = { id: string; name: string; query: string };

// ---------- Tasks ----------

export const PRIORITIES = [0, 1, 2, 3] as const;
/** 0 none, 1 low, 2 medium, 3 high */
export type Priority = (typeof PRIORITIES)[number];
export const PRIORITY_LABEL: Record<Priority, string> = { 0: "None", 1: "Low", 2: "Medium", 3: "High" };
/** Priority mark colour (design tokens --prio-*); none is muted. */
export const PRIORITY_VAR: Record<Priority, string> = { 0: "var(--muted)", 1: "var(--prio-low)", 2: "var(--prio-med)", 3: "var(--prio-high)" };

export const TASK_STATUSES = ["open", "done", "wont_do"] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

/**
 * When a task happens (its planned date). `day` is all-day on a local date; `timed` has a real start
 * and end; `someday` means "not now" and keeps the task out of Today, Upcoming, the calendar and the Matrix (D267).
 */
export type Schedule =
  | { kind: "none" }
  | { kind: "someday" }
  | { kind: "day"; date: LocalDate }
  | { kind: "timed"; start: Instant; end: Instant };

/**
 * Waiting for (D267): a person getting back to you by `followUp`, or another task being completed.
 * A waiting task leaves Today and Upcoming until then (`domain/waiting.ts`).
 */
export type Waiting = { kind: "person"; who: string; followUp: LocalDate } | { kind: "task"; taskId: string };

export type Reminder =
  /** Timed tasks: N minutes before start. */
  | { kind: "before"; minutes: number }
  /** Day tasks: at a wall-clock time, N days before the date. */
  | { kind: "dayOf"; daysBefore: number; time: string };

export type ChecklistItem = { id: string; title: string; done: boolean };

export type Recurrence = {
  /** RFC 5545 RRULE body without DTSTART, e.g. `FREQ=WEEKLY;BYDAY=MO,WE`. Anchored at the task's schedule. */
  rule: string;
  /** Excluded occurrence keys (see recurrence.ts `occurrenceKey`). */
  exdates: string[];
  /** IANA zone the series' start was written in; null on older rows (TIME-03). Keeps a timed series' wall clock when the device zone changes. */
  tz: string | null;
};

export type Task = {
  id: string;
  title: string;
  /** Markdown */
  description: string;
  listId: string;
  parentId: string | null;
  sectionId: string | null;
  status: TaskStatus;
  priority: Priority;
  schedule: Schedule;
  /** The local date it must be done by, independent of the planned date; drives Matrix urgency. */
  deadline: LocalDate | null;
  /** Expected minutes. A timed task's duration is its end minus its start, so this is for untimed tasks. */
  durationMin: number | null;
  waiting: Waiting | null;
  /** The account responsible for this task in a shared list (D366); null when nobody is. */
  assigneeId: string | null;
  /** Minutes the user entered by hand as the real time taken (learn-durations, D373); overrides timer time. null: none. */
  actualMin: number | null;
  /** Study plan (D374): an exam or assignment whose studying is planned; `{ kind: "none" }` for any other task. */
  study: Study;
  /** The exam or assignment whose plan generated this study session (D374); null for tasks the user wrote. */
  generatedFrom: string | null;
  recurrence: Recurrence | null;
  /** Set on an occurrence detached from a series (edited or completed individually). */
  recurrenceParentId: string | null;
  tags: string[];
  checklist: ChecklistItem[];
  reminders: Reminder[];
  sortOrder: number;
  pinned: boolean;
  createdAt: Instant;
  updatedAt: Instant;
  completedAt: Instant | null;
  /** Soft delete; purged on next launch. Makes undo a single write. */
  deletedAt: Instant | null;
};

export const MAX_SUBTASK_DEPTH = 5;

/**
 * A saved task tree (D337). Lives in settings, not a table, so it syncs with them. Dates are day offsets from the
 * template root's date, so inserting it on another day keeps the spacing; tags are names, not ids.
 */
export type TemplateNode = {
  title: string;
  description: string;
  priority: Priority;
  tags: string[];
  /** Checklist item titles; they start unchecked. */
  checklist: string[];
  durationMin: number | null;
  /** `time` (HH:mm) makes it a timed task of `durationMin` minutes; null is all-day. */
  when: { offset: number; time: string | null } | null;
  reminders: Reminder[];
  children: TemplateNode[];
};
export type TaskTemplate = { id: string; name: string; root: TemplateNode };

/** Defaults for tasks made from quick add (D338). Tokens and the view's own context win. */
export type TaskDefaults = {
  /** Minutes before a timed task starts; null is no default reminder. */
  reminderMin: number | null;
  /** Where a task with no `~list` and no list context lands; null is Inbox. */
  listId: string | null;
  priority: Priority;
};

export const LIST_LAYOUTS = ["list", "kanban", "timeline"] as const;
export type ListLayout = (typeof LIST_LAYOUTS)[number];

export const INBOX_ID = "inbox";

export type TaskList = {
  id: string;
  name: string;
  color: string | null;
  /** Icon key (`components/ui/AppIcon`); older data may hold an emoji. Column: `emoji`. */
  icon: string | null;
  folderId: string | null;
  pinned: boolean;
  archived: boolean;
  /** Tint the list's background with its color. */
  tint: boolean;
  layout: ListLayout;
  sortOrder: number;
};

export type Folder = { id: string; name: string; parentId: string | null; sortOrder: number; collapsed: boolean };
export type Section = { id: string; listId: string; name: string; sortOrder: number };
export type Tag = { id: string; name: string; color: string | null };

export const ACTIVITY_KINDS = [
  "created", "completed", "reopened", "wont_do", "moved", "scheduled", "priority", "renamed",
  "restored", // also written by the server when an edit made after a delete brings the task back (D365)
  "deleted", "notes", "tags", "section", "edited", // D371
] as const;
export type ActivityKind = (typeof ACTIVITY_KINDS)[number];
/**
 * One entry of a task's change log (D371). `log` is null on entries from older apps: their one-line `detail` still
 * shows, without Undo. `actorId` is the account the server stamped on the entry (the friend, on a share).
 */
export type Activity = { id: string; taskId: string; at: Instant; kind: ActivityKind; detail: string; actorId: string | null; log: ChangeLog | null };

// ---------- Calendar ----------

export const COUNTDOWN_MODES = ["until", "since"] as const;
export type CountdownMode = (typeof COUNTDOWN_MODES)[number];

/** A standalone calendar entry. Not a task: no status, list or priority. */
export type CalendarEvent = {
  id: string;
  title: string;
  notes: string;
  /** `day` (all-day, spanning `spanDays`) or `timed`. Never `none`. */
  schedule: Schedule;
  spanDays: number;
  color: string | null;
  recurrence: Recurrence | null;
  recurrenceParentId: string | null;
  /** `ics` events came from a .ics import or a calendar subscription and are read-only. */
  source: "local" | "ics";
  /** The calendar subscription that owns this event; it is replaced on every refresh. */
  subscriptionId: string | null;
  /** All-day events only: shown as days until or since the date (D163). */
  countdown: CountdownMode | null;
  /** A pinned countdown shows as a chip at the top of Today. */
  pinned: boolean;
  /** The Google or Outlook calendar this event lives in (FEAT-01, D345); absent for Momentum-only events. */
  link?: CalendarLink;
  createdAt: Instant;
  updatedAt: Instant;
  deletedAt: Instant | null;
};

export const CAL_PROVIDERS = ["google", "microsoft"] as const;
export type CalProvider = (typeof CAL_PROVIDERS)[number];
/**
 * Where a linked event lives on the provider. `externalId` is null until the `calendar` function has
 * created it there; `syncedAt` is the `updatedAt` it last reconciled, so a differing `updatedAt` is a
 * Momentum edit still to send (calendarSync.ts `pushAction`).
 */
export type CalendarLink = { provider: CalProvider; calendarId: string; externalId: string | null; etag: string | null; syncedAt: Instant | null };

export const CAL_VIEWS = ["day", "5day", "week", "month", "agenda"] as const;
export type CalView = (typeof CAL_VIEWS)[number];
export const COLOR_BYS = ["list", "priority", "tag"] as const;
export type CalendarSettings = {
  view: CalView;
  colorBy: (typeof COLOR_BYS)[number];
  showCompleted: boolean;
  showHabits: boolean;
  showFocus: boolean;
  density: (typeof DENSITIES)[number];
  arrangeOpen: boolean;
  /** Auto-plan: whether a calendar's all-day events block the day, by `calendarOf` key (D369). Unset is the default. */
  allDay: Record<string, AllDay>;
};

// ---------- View options ----------

export const GROUP_BYS = ["none", "list", "date", "priority", "tag"] as const;
export type GroupBy = (typeof GROUP_BYS)[number];
export const SORT_BYS = ["manual", "date", "priority", "created", "title"] as const;
export type SortBy = (typeof SORT_BYS)[number];
/** How a task view shows its tasks (D164). Board needs sections, so only lists have it; it lives on the list (`TaskList.layout`). */
export const VIEW_MODES = ["list", "matrix", "timeline"] as const;
export type ViewMode = (typeof VIEW_MODES)[number];
export type ViewOptions = {
  groupBy: GroupBy;
  sortBy: SortBy;
  /** On a list, "matrix" overrides the list's own layout and "list" means "use the list's layout" (D193). */
  mode: ViewMode;
};

// ---------- Settings ----------

export const THEMES = ["light", "dark", "system"] as const;
export const DENSITIES = ["comfortable", "compact"] as const;
/** "system" follows the OS reduced-motion setting (Windows: Animation effects). */
export const MOTIONS = ["system", "on", "off"] as const;
/** Scale (D202, D211): one factor for the whole window, applied as the webview zoom; any value from MIN to MAX in STEPs. */
export const SCALE_MIN = 0.8;
export const SCALE_MAX = 1.75; // v1.0.1 offered up to 175%; a lower max would shrink those users on update.
export const SCALE_STEP = 0.05;
export const SIDES = ["left", "right"] as const;
/** Where a task opens (D215): the side panel, or a window centred over the app. */
export const TASK_OPENS = ["side", "center"] as const;
/** Window layouts (D114): a sidebar, or one navigation bar across the top or bottom. */
export const LAYOUTS = ["sidebar", "bar"] as const;
export type Layout = (typeof LAYOUTS)[number];
export const BAR_POSITIONS = ["top", "bottom"] as const;
export type BarPosition = (typeof BAR_POSITIONS)[number];
/** The bar is a flat strip on the window edge, or a floating dock detached from it (D210). */
export const BAR_STYLES = ["flat", "floating"] as const;
export type BarStyle = (typeof BAR_STYLES)[number];
/** Behind the whole app (D222): nothing, a colour, or an image file in the app's `backgrounds` folder, dimmed by `dim` percent. */
export type Background = { kind: "none" } | { kind: "color"; hex: string } | { kind: "image"; file: string; dim: number; blur: boolean };
export const DIM_MAX = 80;
export const DIM_DEFAULT = 40;
export const TIME_FORMATS = ["12h", "24h"] as const;
/** Date order (FEAT-12): follow the OS locale, or day/month, month/day, year-first. */
export const DATE_FORMATS = ["system", "dmy", "mdy", "iso"] as const;
/** High contrast (FEAT-15): "system" follows the OS (prefers-contrast: more). */
export const CONTRASTS = ["system", "normal", "high"] as const;
/** date-fns weekStartsOn: Sunday, Monday, Saturday. */
export const WEEK_STARTS = [0, 1, 6] as const;
export type WeekStart = (typeof WEEK_STARTS)[number];

export const NOTIFY_STYLES = ["popup", "system", "both"] as const;
export const NOTIFY_CORNERS = ["bottom-right", "top-right"] as const;
export const NOTIFY_CHAT_MODES = ["all", "mentions", "off"] as const;
export const NOTIFY_FRIEND_FOCUS_MODES = ["all", "selected", "off"] as const;
export type NotifySettings = {
  enabled: boolean;
  /** popup: Momentum's card with Done / Snooze / Open; system: the OS toast; both. */
  style: (typeof NOTIFY_STYLES)[number];
  corner: (typeof NOTIFY_CORNERS)[number];
  sound: boolean;
  taskReminders: boolean;
  habitReminders: boolean;
  /** Timed tasks and events, as they start. */
  starts: boolean;
  /** Daily summary of due and overdue tasks at `digestTime` (HH:MM). */
  digest: boolean;
  digestTime: string;
  focus: boolean;
  quickAdd: boolean;
  /** Shared-list chat & comment notifications. */
  chatMessages: (typeof NOTIFY_CHAT_MODES)[number];
  /** Empty means everyone; non-empty restricts chat/mention notifications to these friend account IDs. */
  chatAllowedFrom: string[];
  /** List IDs muted from chat notifications. */
  mutedLists: string[];
  /** Notify when a friend starts a focus session. */
  friendFocus: (typeof NOTIFY_FRIEND_FOCUS_MODES)[number];
  /** Friend account IDs when `friendFocus === "selected"`. */
  friendFocusIds: string[];
  /** Only send desktop/popup social notifications when Momentum is unfocused. */
  socialOnlyWhenAway: boolean;
};

export const SOUNDS = ["chime", "pop", "ding", "marimba", "fanfare", "none"] as const;
export type SoundName = (typeof SOUNDS)[number];
/** Timer alarms only: completion sounds went with the rewards (D256). */
export const SOUND_EVENTS = ["focusEnd", "longBreak"] as const;
export type SoundEvent = (typeof SOUND_EVENTS)[number];
export type SoundSettings = {
  enabled: boolean;
  /** 0..1 */
  volume: number;
  picks: Record<SoundEvent, SoundName>;
};

/** How many focus phases a pomodoro session runs: until stopped, or exactly `count` (D75). */
export type Cycles = { kind: "infinite" } | { kind: "finite"; count: number };

export type QuadrantColors = [QuadrantColor | null, QuadrantColor | null, QuadrantColor | null, QuadrantColor | null];

/** Which tasks from lists other people share with me reach my own views (D411). */
export const SHARED_TASKS_MODES = ["assigned", "all", "none"] as const;
export type SharedTasksMode = (typeof SHARED_TASKS_MODES)[number];
export const SHARED_TASKS_LABEL: Record<SharedTasksMode, string> = { assigned: "Assigned to me", all: "All", none: "None" };

export type Settings = {
  /** Opt-in activation counts (D400). */
  analytics: Analytics;
  /** Tasks from others' shared lists in Today, Upcoming, Calendar, stats and reminders (D411): a default, and per-list overrides by list id. */
  sharedTasks: { mode: SharedTasksMode; lists: Record<string, SharedTasksMode> };
  /** "What fills your week?" (D385): names, default planning hours and sample data only. null until answered. */
  weekFill: WeekFill | null;
  /** The sidebar group heading the user typed; "" keeps the vocab default (Courses / Lists). */
  listsLabel: string;
  /** The setup flow last finished or skipped (D387): below SETUP_VERSION, onboarding opens once, also for people who set up before v2. */
  setupVersion: number;
  theme: (typeof THEMES)[number];
  /** #rrggbb */
  /** Theme accent preset (D198); tokens.css styles it per theme. */
  accent: AccentId;
  density: (typeof DENSITIES)[number];
  motion: (typeof MOTIONS)[number];
  scale: number;
  layout: Layout;
  barPosition: BarPosition;
  barStyle: BarStyle;
  background: Background;
  sidebarSide: (typeof SIDES)[number];
  taskOpen: (typeof TASK_OPENS)[number];
  sidebarCollapsed: boolean;
  defaultView: ViewId;
  /** Views pinned to the sidebar's main group, in order; every other view sits under More (D394). */
  navMain: ViewId[];
  weekStart: WeekStart;
  timeFormat: (typeof TIME_FORMATS)[number];
  dateFormat: (typeof DATE_FORMATS)[number];
  contrast: (typeof CONTRASTS)[number];
  /** Natural-language parsing in quick add. */
  smartParse: boolean;
  /** Task views list finished tasks too (D213). The calendar has its own `calendar.showCompleted`. */
  showCompleted: boolean;
  /** Task views hide tasks finished more than this many days ago; 0 keeps them (FEAT-17). The Logbook and stats still count them. */
  viewOptions: Record<string, ViewOptions>;
  savedFilters: SavedFilter[];
  calendar: CalendarSettings;
  matrix: { importantPriorities: Priority[]; urgentDays: number };
  /** Quadrant colours (D85), indexed by quadrant - 1: an accent preset, or null for the theme default. */
  matrixColors: QuadrantColors;
  /** Closing the window hides to the tray (reminders keep firing). */
  closeToTray: boolean;
  /** `momentum` is on this device's PATH (D264). */
  cliOnPath: boolean;
  launchAtStartup: boolean;
  /** Look for a new release on GitHub at launch (D59). */
  checkUpdates: boolean;
  /** Shows the advanced settings pages (Agents). Per device. */
  developerMode: boolean;
  /** Profile picture: a small JPEG data URL, or null for initials. */
  avatar: string | null;
  notify: NotifySettings;
  /** Evening nudge for habits whose running streak is about to break (D232 batch); `time` is `HH:MM`. */
  streakReminder: { on: boolean; time: string };
  /** Start a focus session when a time-blocked task begins. Per device. */
  autoFocus: boolean;
  sounds: SoundSettings;
  /** The first-run welcome tour has been shown. */
  onboarded: boolean;
  gettingStarted: GettingStarted;
  /** Tauri accelerator, e.g. `CommandOrControl+Shift+A`. */
  quickAddShortcut: string;
  /** Toggles the mini window (D80). */
  miniShortcut: string;
  /** Push-to-talk for voice quick-add (D81); same format, never equal to `quickAddShortcut`. */
  voiceShortcut: string;
  /** Input device name for voice (D94); null = system default. */
  voiceMic: string | null;
  pomodoro: { focusMin: number; shortMin: number; longMin: number; longEvery: number; cycles: Cycles };
  /** Day ends at (D267): the hour, 0–5, when "today" rolls over (`domain/dates.ts` `todayLocal`). */
  dayEndHour: number;
  /** One thing (D267): Today shows a single task; Low energy limits it to tasks of 15 minutes or less. Per device. */
  oneThing: { on: boolean; energy: Energy };
  /** Today's and Upcoming's own Manual order (D331): task ids in display order, per view. Ids not listed follow, in their usual order. */
  manualOrder: Record<string, string[]>;
  /** Saved task trees (D337). */
  templates: TaskTemplate[];
  taskDefaults: TaskDefaults;
  /** Auto-plan (D368, D369): off by default; the planner's settings except the horizon. */
  autoPlan: AutoPlanPrefs;
  /** Learned estimates (D373): how far Durations are off, per list, and how far to use that. */
  learn: LearnSettings;
  /** Study mode (D374): session length, daily cap, lead days, review share and per-subject default hours. */
  study: StudyPrefs;
};

export type AutoPlanPrefs = { on: boolean } & Omit<AutoPlanSettings, "horizonDays">;

export const ENERGIES = ["normal", "low"] as const;
export type Energy = (typeof ENERGIES)[number];
