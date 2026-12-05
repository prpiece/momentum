import { describe, expect, it } from "vitest";
import { AUTO_PLAN_DEFAULTS } from "./autoPlan";
import { DEFAULT_SETTINGS, DEVICE_SETTING_KEYS, USER_SETTING_KEYS, parseSettings, userSettingsPatch, withRemoteSettings } from "./settings";
import type { Settings } from "./types";

describe("parseSettings", () => {
  it("starts people who set up before v2 on Both and shows them setup once (D387)", () => {
    const old = parseSettings({ onboarded: true, theme: "dark" });
    expect(old.weekFill).toBe("both");
    expect(old.setupVersion).toBe(0);
    expect(parseSettings({ onboarded: true, weekFill: null, setupVersion: 2 }).weekFill).toBeNull();
    expect(parseSettings({}).weekFill).toBeNull();
  });

  it("returns defaults for garbage", () => {
    expect(parseSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings("nope")).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings([])).toEqual(DEFAULT_SETTINGS);
  });

  it("parses the learned-durations setting, defaulting to Suggest (D373)", () => {
    expect(DEFAULT_SETTINGS.learn).toEqual({ mode: "suggest", useGlobal: false, resetAt: {} });
    expect(parseSettings({ learn: { mode: "plan", useGlobal: true, resetAt: { a: "2026-11-01", b: "soon", c: 5 } } }).learn).toEqual({ mode: "plan", useGlobal: true, resetAt: { a: "2026-11-01" } });
    expect(parseSettings({ learn: { mode: "always", useGlobal: "yes" } }).learn).toEqual(DEFAULT_SETTINGS.learn);
    expect(parseSettings({ learn: 3 }).learn).toEqual(DEFAULT_SETTINGS.learn);
  });

  it("parses which shared-list tasks reach my views, defaulting to Assigned to me (D411)", () => {
    expect(DEFAULT_SETTINGS.sharedTasks).toEqual({ mode: "assigned", lists: {} });
    expect(parseSettings({ sharedTasks: { mode: "nope", lists: { a: "all", b: "some" } } }).sharedTasks).toEqual({ mode: "assigned", lists: { a: "all" } });
  });

  it("keeps valid fields and replaces invalid ones individually", () => {
    const s = parseSettings({ theme: "dark", accent: "#2F6FED", density: "huge", weekStart: 3, sidebarSide: "right" });
    expect(s.theme).toBe("dark");
    expect(s.accent).toBe("ocean");
    expect(parseSettings({ accent: "#abcdef" }).accent).toBe(DEFAULT_SETTINGS.accent);
    expect(s.density).toBe(DEFAULT_SETTINGS.density);
    expect(s.weekStart).toBe(DEFAULT_SETTINGS.weekStart);
    expect(s.sidebarSide).toBe("right");
  });

  it("falls back to the side panel for an unknown task-open mode", () => {
    expect(parseSettings({ taskOpen: "popup" }).taskOpen).toBe("side");
    expect(parseSettings({ taskOpen: "center" }).taskOpen).toBe("center");
  });

  it("keeps preset and valid hex quadrant colours", () => {
    expect(parseSettings({ matrixColors: ["#2F6FED", "red", "#ABCDEF", "graphite"] }).matrixColors).toEqual(["ocean", null, "#abcdef", "graphite"]);
    expect(parseSettings({ matrixColors: "nope" }).matrixColors).toEqual([null, null, null, null]);
  });

  it("round-trips every non-default setting through save and load", () => {
    const s: Settings = {
      analytics: { consent: "granted", id: "a1b2c3d4-0000", seen: ["task_first_added"] },
      sharedTasks: { mode: "all", lists: { l1: "none" } },
      weekFill: "studying", listsLabel: "", setupVersion: 2, theme: "dark", accent: "teal", density: "compact", motion: "on", scale: 1.25, layout: "bar", barPosition: "bottom", barStyle: "floating", background: { kind: "image", file: "a1-b2.webp", dim: 55, blur: false }, sidebarSide: "right", taskOpen: "center",
      sidebarCollapsed: true, defaultView: "inbox", navMain: ["inbox", "friends"], weekStart: 0, timeFormat: "12h", dateFormat: "dmy", contrast: "high", smartParse: false, showCompleted: false,
      viewOptions: { inbox: { groupBy: "priority", sortBy: "date", mode: "timeline" } }, savedFilters: [{ id: "f", name: "Work", query: "#work" }],
      calendar: { view: "month", colorBy: "priority", showCompleted: false, showHabits: true, showFocus: true, density: "compact", arrangeOpen: false, allDay: {} },
      matrix: { importantPriorities: [3], urgentDays: 5 }, matrixColors: ["teal", null, null, "ocean"], closeToTray: false, launchAtStartup: true, cliOnPath: true, checkUpdates: false, developerMode: true, avatar: "data:image/jpeg;base64,AA",
      notify: { enabled: false, style: "popup", corner: "top-right", sound: false, taskReminders: false, habitReminders: false, starts: false, digest: false, digestTime: "21:30", focus: false, quickAdd: false, chatMessages: "all", chatAllowedFrom: ["u1"], mutedLists: ["l1"], friendFocus: "selected", friendFocusIds: ["u2"], socialOnlyWhenAway: false },
      streakReminder: { on: false, time: "20:15" }, autoFocus: true,
      sounds: { enabled: false, volume: 0.3, picks: { focusEnd: "marimba", longBreak: "fanfare" } },
      onboarded: true, gettingStarted: { dismissed: true, done: ["habits", "tokens"], seenVersion: "1.0.0" }, quickAddShortcut: "CommandOrControl+N", miniShortcut: "Alt+F9", voiceShortcut: "Alt+Space", voiceMic: "USB Mic", pomodoro: { focusMin: 50, shortMin: 10, longMin: 30, longEvery: 3, cycles: { kind: "finite", count: 6 } },
      dayEndHour: 3, oneThing: { on: true, energy: "low" }, templates: [], taskDefaults: { reminderMin: 10, listId: "x", priority: 2 }, manualOrder: { today: ["a", "b"] },
      autoPlan: { on: true, workingHours: [[], [{ start: "08:00", end: "12:00" }], [], [], [], [], []], bufferMin: 0, minChunkMin: 15, maxChunkMin: 90, dailyCapMin: 300, planLate: true },
      learn: { mode: "plan", useGlobal: true, resetAt: { l1: "2026-11-01" } },
      study: { sessionMin: 50, minSessionMin: 30, maxSessionMin: 100, dailyCapMin: 180, leadDays: 2, reviewPct: 20, subjectMin: { chem: 600 } },
    };
    expect(parseSettings(JSON.parse(JSON.stringify(s)))).toEqual(s);
  });

  it("keeps study settings sane: lengths in order, bad defaults dropped (D374)", () => {
    expect(parseSettings({}).study).toEqual(DEFAULT_SETTINGS.study);
    const s = parseSettings({ study: { sessionMin: 500, minSessionMin: 40, maxSessionMin: 20, dailyCapMin: 5, leadDays: -1, reviewPct: 90, subjectMin: { a: 120, b: -3, c: "x" } } }).study;
    expect(s.minSessionMin).toBeLessThanOrEqual(s.sessionMin);
    expect(s.sessionMin).toBeLessThanOrEqual(s.maxSessionMin);
    expect(s).toMatchObject({ dailyCapMin: 240, leadDays: 1, reviewPct: 15, subjectMin: { a: 120 } });
  });

  it("ignores stored keys for retired reward settings (D256)", () => {
    const s = parseSettings({ sounds: { enabled: true, volume: 0.5, picks: { task: "ding", habit: "pop", streak: "fanfare", dayDone: "chime", focusEnd: "marimba" } } });
    expect(s.sounds).toEqual({ enabled: true, volume: 0.5, picks: { focusEnd: "marimba", longBreak: DEFAULT_SETTINGS.sounds.picks.longBreak } });
  });

  it("migrates zoom and text size into one scale, clamped to the range", () => {
    expect(parseSettings({ zoom: 1.25, fontSize: "md" }).scale).toBe(1.25);
    expect(parseSettings({ zoom: 1, fontSize: "xxl" }).scale).toBe(1.3);
    expect(parseSettings({ zoom: 1.1, fontSize: "lg" }).scale).toBe(1.2);
    expect(parseSettings({ zoom: 0.9, fontSize: "sm" }).scale).toBe(0.85);
    expect(parseSettings({ zoom: 3, fontSize: "xxl" }).scale).toBe(1.75);
    expect(parseSettings({ fontSize: "bogus", zoom: "x" }).scale).toBe(1);
    expect(parseSettings({ scale: 1.5, zoom: 0.8 }).scale).toBe(1.5);
  });

  it("clamps a saved scale to 0.8-1.75 in 0.05 steps", () => {
    expect(parseSettings({ scale: 2 }).scale).toBe(1.75);
    expect(parseSettings({ scale: 1.75 }).scale).toBe(1.75);
    expect(parseSettings({ scale: 0.1 }).scale).toBe(0.8);
    expect(parseSettings({ scale: 1.17 }).scale).toBe(1.15);
    expect(parseSettings({ scale: 1.1500000000000001 }).scale).toBe(1.15);
    expect(parseSettings({ scale: "big" }).scale).toBe(1);
    expect(parseSettings({ scale: NaN }).scale).toBe(1);
  });

  it("parses the bar style, defaulting to flat", () => {
    expect(parseSettings({ layout: "bar", barStyle: "floating" }).barStyle).toBe("floating");
    expect(parseSettings({ barStyle: "glass" }).barStyle).toBe("flat");
    expect(parseSettings({}).barStyle).toBe("flat");
  });

  it("keeps the voice shortcut apart from the quick-add one", () => {
    expect(parseSettings({ voiceShortcut: "Alt+V" }).voiceShortcut).toBe("Alt+V");
    expect(parseSettings({ voiceMic: 5 }).voiceMic).toBeNull();
    expect(parseSettings({ quickAddShortcut: "Alt+V", voiceShortcut: "Alt+V" }).voiceShortcut).toBe("CommandOrControl+Alt+Space");
    expect(parseSettings({ voiceShortcut: "Alt V; rm" }).voiceShortcut).toBe("CommandOrControl+Alt+Space");
  });

  it("keeps the mini-window shortcut apart from quick add and push-to-talk", () => {
    expect(parseSettings({ miniShortcut: "Alt+B" }).miniShortcut).toBe("Alt+B");
    expect(parseSettings({ quickAddShortcut: "Alt+B", miniShortcut: "Alt+B" }).miniShortcut).toBe("CommandOrControl+Alt+M");
    expect(parseSettings({ voiceShortcut: "Alt+B", miniShortcut: "Alt+B" }).miniShortcut).toBe("CommandOrControl+Alt+M");
  });

  it("parses the pomodoro cycle count at the boundary", () => {
    const c = (cycles: unknown) => parseSettings({ pomodoro: { cycles } }).pomodoro.cycles;
    expect(c(undefined)).toEqual({ kind: "infinite" });
    expect(c({ kind: "finite", count: 99 })).toEqual({ kind: "finite", count: 24 });
    expect(c({ kind: "finite", count: 0 })).toEqual({ kind: "finite", count: 1 });
    expect(c({ kind: "finite", count: "x" })).toEqual({ kind: "infinite" });
    expect(c({ kind: "bogus", count: 3 })).toEqual({ kind: "infinite" });
  });

  it("keeps well-formed saved filters only", () => {
    const savedFilters = [
      { id: "a", name: "Work", query: "#work" },
      { id: "a", name: "dupe", query: "x" },
      { id: "b", name: " ", query: "!high" },
      { id: "c", name: "no query" },
      "junk",
    ];
    expect(parseSettings({ savedFilters }).savedFilters).toEqual([
      { id: "a", name: "Work", query: "#work" },
      { id: "b", name: "!high", query: "!high" },
    ]);
    expect(parseSettings({ defaultView: "filter:a" }).defaultView).toBe("filter:a");
  });

  it("carries merged smart lists over to their new ids", () => {
    expect(parseSettings({ defaultView: "next7" }).defaultView).toBe("upcoming");
    expect(parseSettings({ defaultView: "wontdo" }).defaultView).toBe("today");
    expect(parseSettings({ defaultView: "overdue" }).defaultView).toBe(DEFAULT_SETTINGS.defaultView);
    expect(parseSettings({ viewOptions: { tomorrow: { groupBy: "priority", sortBy: "title" } } }).viewOptions).toEqual({
      upcoming: { groupBy: "priority", sortBy: "title", mode: "list" },
    });
  });

  it("lands retired start views on Today, set up like the page they replace", () => {
    const logbook = parseSettings({ defaultView: "logbook", viewOptions: { logbook: { groupBy: "list", sortBy: "title" } } });
    expect([logbook.defaultView, logbook.viewOptions]).toEqual(["today", {}]);
    const matrix = parseSettings({ defaultView: "matrix" });
    expect([matrix.defaultView, matrix.viewOptions.today.mode]).toEqual(["today", "matrix"]);
    expect(parseSettings({ defaultView: "countdown" }).defaultView).toBe("calendar");
    expect(parseSettings(matrix)).toEqual(matrix);
  });

  it("shows completed tasks by default, and keeps the global setting", () => {
    expect(parseSettings({}).showCompleted).toBe(true);
    expect(parseSettings({ showCompleted: false }).showCompleted).toBe(false);
    expect("showCompleted" in parseSettings({ viewOptions: { today: { showCompleted: false } } }).viewOptions.today).toBe(false);
  });

  it("is idempotent", () => {
    const once = parseSettings({ theme: "light", defaultView: "calendar" });
    expect(parseSettings(once)).toEqual(once);
  });
});

describe("parseSettings view options", () => {
  it("keeps valid per-view options and repairs bad fields", () => {
    const s = parseSettings({ viewOptions: { today: { groupBy: "priority", sortBy: "nope" }, x: 5 } });
    expect(s.viewOptions).toEqual({ today: { groupBy: "priority", sortBy: "date", mode: "list" } });
    expect(parseSettings({ viewOptions: { "list:a": { mode: "kanban" } } }).viewOptions["list:a"]).toEqual({ groupBy: "none", sortBy: "manual", mode: "list" });
  });

  it("accepts list and tag views as default view", () => {
    expect(parseSettings({ defaultView: "list:abc" }).defaultView).toBe("list:abc");
    expect(parseSettings({ defaultView: "list:" }).defaultView).toBe(DEFAULT_SETTINGS.defaultView);
  });
});

describe("parseSettings matrix rules", () => {
  it("keeps valid rules and rejects unsatisfiable ones", () => {
    expect(parseSettings({ matrix: { importantPriorities: [3, 3, 9], urgentDays: 5 } }).matrix).toEqual({ importantPriorities: [3], urgentDays: 5 });
    expect(parseSettings({ matrix: { importantPriorities: [0, 1, 2, 3], urgentDays: -1 } }).matrix).toEqual(DEFAULT_SETTINGS.matrix);
    expect(parseSettings({ matrix: { importantPriorities: [] } }).matrix.importantPriorities).toEqual([2, 3]);
  });
});

describe("parseSettings migrations", () => {
  it("carries the old single notifications switch into notify.enabled and repairs bad fields", () => {
    expect(parseSettings({ notifications: false }).notify.enabled).toBe(false);
    const n = parseSettings({ notify: { style: "fax", digestTime: "25:00", starts: false, chatMessages: "loud", chatAllowedFrom: ["a", 5, "", "a"], mutedLists: ["l1", null], friendFocus: "everybody", friendFocusIds: ["b", "b"], socialOnlyWhenAway: "no" } }).notify;
    expect([n.enabled, n.style, n.digestTime, n.starts]).toEqual([true, "both", "08:00", false]);
    expect([n.chatMessages, n.chatAllowedFrom, n.mutedLists, n.friendFocus, n.friendFocusIds, n.socialOnlyWhenAway]).toEqual(["mentions", ["a"], ["l1"], "all", ["b"], true]);
  });

  it("repairs a bad streak reminder and defaults auto-focus off", () => {
    expect(parseSettings({}).streakReminder).toEqual({ on: true, time: "18:00" });
    expect(parseSettings({ streakReminder: { on: "yes", time: "7pm" } }).streakReminder).toEqual({ on: true, time: "18:00" });
    expect(parseSettings({}).autoFocus).toBe(false);
  });

  it("maps the retired 3-day calendar view to 5 days", () => {
    expect(parseSettings({ calendar: { view: "3day" } }).calendar.view).toBe("5day");
  });

  it("keeps each calendar's all-day busy/free choice and drops anything else", () => {
    expect(parseSettings({}).calendar.allDay).toEqual({});
    expect(parseSettings({ calendar: { allDay: { local: "free", "sub:s1": "busy", "google:x": "maybe", bad: 1 } } }).calendar.allDay).toEqual({ local: "free", "sub:s1": "busy" });
    expect(parseSettings({ calendar: { allDay: ["free"] } }).calendar.allDay).toEqual({});
  });
});

describe("parseSettings auto-plan (D369)", () => {
  it("is off by default with the planner's defaults", () => {
    const { horizonDays: _, ...rest } = AUTO_PLAN_DEFAULTS;
    expect(parseSettings({}).autoPlan).toEqual({ on: false, ...rest });
    expect(parseSettings({ autoPlan: "yes" }).autoPlan.on).toBe(false);
  });

  it("keeps valid values and replaces invalid ones one by one", () => {
    const week = [[], [{ start: "09:00", end: "12:00" }, { start: "13:00", end: "17:00" }], [{ start: "22:00", end: "02:00" }], [], [], [], []];
    const p = parseSettings({ autoPlan: { on: true, workingHours: week, bufferMin: 10, minChunkMin: 45, maxChunkMin: 120, dailyCapMin: 360, planLate: true } }).autoPlan;
    expect(p).toEqual({ on: true, workingHours: week, bufferMin: 10, minChunkMin: 45, maxChunkMin: 120, dailyCapMin: 360, planLate: true });
    const bad = parseSettings({ autoPlan: { on: 1, bufferMin: -5, minChunkMin: 2.5, maxChunkMin: 10, dailyCapMin: "lots", planLate: "no" } }).autoPlan;
    expect(bad).toEqual({ ...DEFAULT_SETTINGS.autoPlan });
    expect(parseSettings({ autoPlan: { maxChunkMin: null, dailyCapMin: null } }).autoPlan).toMatchObject({ maxChunkMin: null, dailyCapMin: null });
  });

  it("drops malformed working-hour ranges, and a week without seven days", () => {
    const week = [[{ start: "9:00", end: "17:00" }, { start: "09:00", end: "09:00" }, { start: "08:00", end: "24:00" }, "x", { start: "10:00", end: "11:00" }], 3, [], [], [], [], []];
    expect(parseSettings({ autoPlan: { workingHours: week } }).autoPlan.workingHours).toEqual([[{ start: "10:00", end: "11:00" }], [], [], [], [], [], []]);
    expect(parseSettings({ autoPlan: { workingHours: [[], []] } }).autoPlan.workingHours).toEqual(AUTO_PLAN_DEFAULTS.workingHours);
  });
});

describe("parseSettings getting started", () => {
  it("treats pre-v1.0 users as upgraders and drops unknown items", () => {
    expect(parseSettings({ onboarded: true }).gettingStarted).toEqual({ dismissed: false, done: [], seenVersion: "0.9.1" });
    expect(parseSettings({}).gettingStarted.seenVersion).toBeNull();
    expect(parseSettings({ gettingStarted: { done: ["habits", "nope", "habits", 3], seenVersion: "x" } }).gettingStarted).toEqual({ dismissed: false, done: ["habits"], seenVersion: null });
  });
});

describe("parseSettings layout", () => {
  it("maps the four pre-D114 layouts onto sidebar and bar", () => {
    const l = (layout: string) => ((s) => [s.layout, s.barPosition])(parseSettings({ layout, barPosition: "bottom" }));
    expect(l("classic")).toEqual(["sidebar", "top"]);
    expect(l("flat")).toEqual(["sidebar", "top"]);
    expect(l("topbar")).toEqual(["bar", "top"]);
    expect(l("dock")).toEqual(["bar", "bottom"]);
    expect(l("bar")).toEqual(["bar", "bottom"]);
    expect(l("nope")).toEqual(["sidebar", "bottom"]);
  });
  it("validates the background at the boundary", () => {
    const bg = (background: unknown) => parseSettings({ background }).background;
    expect(bg({ kind: "color", hex: "#ABCDEF" })).toEqual({ kind: "color", hex: "#abcdef" });
    expect(bg({ kind: "color", hex: "red" })).toEqual({ kind: "none" });
    expect(bg({ kind: "image", file: "x.png", dim: 200 })).toEqual({ kind: "image", file: "x.png", dim: 80, blur: true });
    expect(bg({ kind: "image", file: "x.png" })).toEqual({ kind: "image", file: "x.png", dim: 40, blur: true });
    expect(bg({ kind: "image", file: "x.png", blur: false })).toEqual({ kind: "image", file: "x.png", dim: 40, blur: false });
    expect(bg({ kind: "image", file: "../x.png", dim: 10 })).toEqual({ kind: "none" });
    expect(bg({ kind: "image", file: "x.svg", dim: 10 })).toEqual({ kind: "none" });
    expect(bg("nope")).toEqual({ kind: "none" });
  });
  it("drops the retired background keys", () => {
    const s = parseSettings({ background: { kind: "gradient", id: "ocean" }, backgroundDim: 50, dockLabels: false });
    expect(s).toEqual(DEFAULT_SETTINGS);
  });
});

describe("manualOrder", () => {
  it("keeps string ids per view and drops junk", () => {
    expect(parseSettings({ manualOrder: { today: ["a", 5, "a", "b"], upcoming: "x", list: null } }).manualOrder).toEqual({ today: ["a", "b"] });
    expect(parseSettings({ manualOrder: [1] }).manualOrder).toEqual({});
  });
});

describe("user and device settings (v1.1)", () => {
  it("puts every setting in exactly one group", () => {
    const all = [...USER_SETTING_KEYS, ...DEVICE_SETTING_KEYS];
    expect(new Set(all).size).toBe(all.length);
    expect([...all].sort()).toEqual(Object.keys(DEFAULT_SETTINGS).sort());
  });

  it("patches only changed user settings", () => {
    const after = { ...DEFAULT_SETTINGS, theme: "dark" as const, scale: 1.25, calendar: { ...DEFAULT_SETTINGS.calendar } };
    expect(userSettingsPatch(DEFAULT_SETTINGS, after)).toEqual({ theme: "dark" });
  });

  it("takes remote user settings but keeps device settings and validates values", () => {
    const local = { ...DEFAULT_SETTINGS, scale: 1.25 };
    const next = withRemoteSettings(local, { theme: "dark", scale: 2, weekStart: "nonsense" });
    expect(next.theme).toBe("dark");
    expect(next.scale).toBe(1.25);
    expect(next.weekStart).toBe(DEFAULT_SETTINGS.weekStart);
  });
});
