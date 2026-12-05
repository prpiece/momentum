import ICAL from "ical.js";
import { describe, expect, it } from "vitest";
import { parseRequest } from "./agentOps";
import { imageType } from "./attachments";
import { calendarItems, resizedSchedule } from "./calendar";
import { keyIn, toGoogle } from "./calendarSync";
import { describeChange, fieldLabel } from "./changeHistory";
import { tasksToCsv } from "./csv";
import { atLocalTime, isInstant } from "./dates";
import { freeMinutes } from "./dayLoad";
import { parseFilter } from "./filter";
import { advance, DEFAULT_POMODORO, start } from "./focus";
import { canNest } from "./folders";
import { bestStreak, currentStreak, isDoneOn, periodValue, type Habit } from "./habits";
import { parseIcs, toIcs } from "./ics";
import { parseGoogleTasks } from "./importGoogle";
import { parseTodoist, todoistRepeat } from "./importTodoist";
import { parseVtodo } from "./importVtodo";
import { after, before, reorder } from "./order";
import { periodRanges } from "./periodStats";
import { buildPopState } from "./popout";
import { parseQuickAdd } from "./quickAdd";
import { missedKeys, shiftSeries, splitSeries } from "./recurrence";
import { digestBetween, remindersBetween } from "./reminders";
import { clampScale, parseSettings } from "./settings";
import { busyBlocks } from "./setupPlan";
import { sessionParts } from "./stats";
import { STUDY_DEFAULTS, planStudy } from "./study";
import { coalesceOutbox, isSyncTarget, keyFromId } from "./sync";
import { inSmartList, type TaskVM } from "./taskViews";
import { templateFromTask } from "./templates";
import type { CalendarEvent, Task } from "./types";
import { matchVoiceCommand } from "./voice";

const baseTask = (over: Partial<Task> = {}): Task => ({
  id: "t1",
  listId: "inbox",
  sectionId: null,
  parentId: null,
  title: "Task",
  description: "",
  priority: 0,
  status: "open",
  schedule: { kind: "none" },
  deadline: null,
  durationMin: null,
  actualMin: null,
  recurrence: null,
  recurrenceParentId: null,
  tags: [],
  checklist: [],
  reminders: [],
  waiting: null,
  study: { kind: "none" },
  generatedFrom: null,
  assigneeId: null,
  pinned: false,
  sortOrder: 0,
  createdAt: "2026-03-01T12:00:00.000Z",
  updatedAt: "2026-03-01T12:00:00.000Z",
  completedAt: null,
  deletedAt: null,
  ...over,
});

const vmOf = (task: Task, blocked = false): TaskVM => ({
  task,
  schedule: task.schedule,
  date: task.schedule.kind === "day" ? task.schedule.date : task.schedule.kind === "timed" ? task.schedule.start.slice(0, 10) : null,
  key: null,
  blocked,
});

describe("audit domain regressions", () => {
  it("sync: isSyncTarget rejects prototype keys, keyFromId handles missing pipe, compactOutbox drops stale _delta", () => {
    expect(isSyncTarget("constructor")).toBe(false);
    expect(isSyncTarget("toString")).toBe(false);
    expect(isSyncTarget("__proto__")).toBe(false);
    expect(isSyncTarget("tasks")).toBe(true);
    expect(keyFromId("habit_checkins", "nopipe")).toEqual({ habit_id: "nopipe", date: "" });

    const out = coalesceOutbox(
      [
        { seq: 1, tbl: "habit_checkins", row_id: "h1|2026-03-01", fields: JSON.stringify({ _delta: 1, value: 1 }), created_at: "2026-03-01T10:00:00.000Z" },
        { seq: 2, tbl: "habit_checkins", row_id: "h1|2026-03-01", fields: JSON.stringify({ value: 5 }), created_at: "2026-03-01T10:01:00.000Z" },
      ],
      0,
    );
    expect(out).toHaveLength(1);
    const merged = JSON.parse(out[0].fields);
    expect(merged.value).toBe(5);
    expect(merged._delta).toBeUndefined();
  });

  it("agentOps: colorOf rejects prototype-chain names", () => {
    expect(() => parseRequest("createList", { name: "X", color: "toString" })).toThrow();
    expect(() => parseRequest("createList", { name: "X", color: "constructor" })).toThrow();
  });

  it("settings: blocks SVG avatar, guards LEGACY_TEXT prototype key and NaN scale", () => {
    expect(parseSettings({ avatar: "data:image/svg+xml,<svg onload=alert(1)>" }).avatar).toBeNull();
    const ok = "data:image/jpeg;base64,/9j/4AAQ";
    expect(parseSettings({ avatar: ok }).avatar).toBe(ok);
    expect(parseSettings({ fontSize: "toString" }).scale).toBe(1);
    expect(clampScale(Number.NaN)).toBe(1);
  });

  it("attachments: imageType rejects prototype-chain extensions", () => {
    expect(imageType("foo.constructor")).toBeNull();
    expect(imageType("foo.toString")).toBeNull();
    expect(imageType("noext")).toBeNull();
    expect(imageType("pic.PNG")).toBe("image/png");
  });

  it("voice: rejects prototype keys and preserves Unicode in matchVoiceCommand", () => {
    expect(matchVoiceCommand("open constructor")).toBeNull();
    expect(matchVoiceCommand("open Café", ["Café"])).toEqual({ kind: "openList", name: "Café" });
    expect(matchVoiceCommand("complete résumé")).toEqual({ kind: "complete", query: "résumé" });
  });

  it("csv: defuses leading tab, CR, and whitespace-prefixed formulas", () => {
    const csv = tasksToCsv(
      [
        baseTask({ title: "\t=cmd|' /C calc'!A0" }),
        baseTask({ id: "t2", title: "\r+1+1" }),
        baseTask({ id: "t3", title: "  =SUM(A1:A2)" }),
      ],
      () => "Inbox",
      (id) => id,
    );
    expect(csv).toContain("'\t=cmd");
    expect(csv).toContain("'\r+1+1");
    expect(csv).toContain("'  =SUM(A1:A2)");
  });

  it("changeHistory: fieldLabel ignores prototype keys; describeChange uses local date for start_at", () => {
    expect(fieldLabel("constructor")).toBe("Constructor");
    // 2026-03-02T01:00:00.000Z is 2026-03-01 20:00 in America/New_York (test TZ).
    const res = describeChange(
      [{ field: "start_at", before: "2026-03-02T01:00:00.000Z", after: "2026-03-03T01:00:00.000Z" }],
      () => "Inbox",
    );
    expect(res).toEqual({ kind: "scheduled", detail: "2026-03-01 → 2026-03-02" });
  });

  it("ics: does not pollute global TimezoneService; toIcs strips CRLF and converts floating UNTIL to UTC Z", () => {
    const malicious = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "BEGIN:VTIMEZONE",
      "TZID:UTC",
      "BEGIN:STANDARD",
      "DTSTART:19700101T000000",
      "TZOFFSETFROM:+0500",
      "TZOFFSETTO:+0500",
      "END:STANDARD",
      "END:VTIMEZONE",
      "BEGIN:VTIMEZONE",
      "TZID:X-Custom-Temp-Zone",
      "BEGIN:STANDARD",
      "DTSTART:19700101T000000",
      "TZOFFSETFROM:+0200",
      "TZOFFSETTO:+0200",
      "END:STANDARD",
      "END:VTIMEZONE",
      "BEGIN:VEVENT",
      "UID:u1",
      "DTSTART;TZID=X-Custom-Temp-Zone:20260301T100000",
      "DTEND;TZID=X-Custom-Temp-Zone:20260301T110000",
      "SUMMARY:Test",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");
    const parsed = parseIcs(malicious, "#000");
    expect(parsed.events).toHaveLength(1);
    expect(ICAL.TimezoneService.has("X-Custom-Temp-Zone")).toBe(false);

    const exported = toIcs(
      [
        baseTask({
          id: "bad\r\nSUMMARY:Injected",
          schedule: { kind: "timed", start: "2026-03-01T14:00:00.000Z", end: "2026-03-01T15:00:00.000Z" },
          recurrence: { rule: "FREQ=DAILY;UNTIL=20260310T235959", exdates: [], tz: "America/New_York" },
        }),
      ],
      [],
    );
    expect(exported).not.toContain("\r\nSUMMARY:Injected");
    expect(exported).toMatch(/RRULE:FREQ=DAILY;UNTIL=\d{8}T\d{6}Z/);
  });

  it("calendarSync: handles DST fall-back #2 exdates without crashing", () => {
    expect(keyIn(new Date("2026-11-01T06:30:00Z"), "America/New_York")).toBe("2026-11-01T01:30#2");
    const ev: CalendarEvent = {
      id: "e1",
      title: "Shift",
      notes: "",
      schedule: { kind: "timed", start: "2026-10-31T05:30:00.000Z", end: "2026-10-31T06:30:00.000Z" },
      spanDays: 1,
      color: null,
      countdown: null,
      pinned: false,
      recurrence: { rule: "FREQ=HOURLY", exdates: ["2026-11-01T01:30#2", "2026-11-02", "bad-key"], tz: "America/New_York" },
      recurrenceParentId: null,
      source: "local",
      subscriptionId: null,
      createdAt: "2026-10-30T00:00:00.000Z",
      updatedAt: "2026-10-30T00:00:00.000Z",
      deletedAt: null,
    };
    const body = toGoogle(ev, "America/New_York");
    expect(Array.isArray(body.recurrence)).toBe(true);
    expect((body.recurrence as string[]).some((l) => l.startsWith("EXDATE;TZID=America/New_York:20261101T013000"))).toBe(true);
  });

  it("recurrence: splitSeries preserves tz & guards COUNT<=0; shiftSeries updates MONTHLY BYDAY; missedKeys caps scan", () => {
    const t = baseTask({
      schedule: { kind: "timed", start: "2026-03-01T14:00:00.000Z", end: "2026-03-01T15:00:00.000Z" },
      recurrence: { rule: "FREQ=DAILY;COUNT=2", exdates: [], tz: "America/New_York" },
    });
    const { head, tail } = splitSeries(t, "2026-03-05T09:00", "t2", "2026-03-01T12:00:00.000Z");
    expect(head?.recurrence?.tz).toBe("America/New_York");
    expect(tail.recurrence?.tz).toBe("America/New_York");
    expect(tail.recurrence?.rule).toContain("COUNT=1");

    const monthly = baseTask({
      schedule: { kind: "day", date: "2026-03-10" }, // 2nd Tuesday
      recurrence: { rule: "FREQ=MONTHLY;BYDAY=2TU", exdates: ["2026-03-10"], tz: null },
    });
    const shifted = shiftSeries(monthly, "2026-03-10", { kind: "day", date: "2026-03-17" }); // 3rd Tuesday (+7d)
    expect(shifted.recurrence?.rule).toContain("BYDAY=+3TU");

    const oldHourly = baseTask({
      schedule: { kind: "timed", start: "1990-01-01T00:00:00.000Z", end: "1990-01-01T01:00:00.000Z" },
      recurrence: { rule: "FREQ=HOURLY", exdates: [], tz: null },
    });
    expect(missedKeys(oldHourly, "2026-03-01").length).toBeLessThanOrEqual(20000);
  });

  it("calendar: includes 23:59:30 items, clamps spanDays>=1, and preserves 23:45-00:00 resize", () => {
    const late = baseTask({
      schedule: { kind: "timed", start: atLocalTime("2026-03-01", "23:59").toISOString().replace(":00.000Z", ":30.000Z"), end: atLocalTime("2026-03-02", "00:15").toISOString() },
      recurrence: { rule: "FREQ=DAILY", exdates: [], tz: null },
    });
    const items = calendarItems({ tasks: [vmOf(late)], events: [], colorOf: () => "#000", showCompleted: false }, "2026-03-01", "2026-03-01");
    expect(items.length).toBe(1);

    const lateBlock = { kind: "timed" as const, start: atLocalTime("2026-03-01", "23:45").toISOString(), end: atLocalTime("2026-03-02", "00:00").toISOString() };
    const resized = resizedSchedule(lateBlock, "end", 1425, "2026-03-01");
    expect(resized.kind === "timed" && Date.parse(resized.end) > Date.parse(resized.start)).toBe(true);
  });

  it("dates: isInstant requires explicit Z or offset", () => {
    expect(isInstant("2026-03-01T09:00")).toBe(false);
    expect(isInstant("Thu Jan 01 1970")).toBe(false);
    expect(isInstant("2026-03-01T09:00:00Z")).toBe(true);
    expect(isInstant("2026-03-01T09:00:00+05:30")).toBe(true);
  });

  it("importers: VTODO safe parse, Todoist ReDoS + bounds + BOM JSON, Google Tasks invalid date", () => {
    expect(parseVtodo("not an ics file")).toBeNull();
    expect(parseGoogleTasks({ kind: "tasks#taskList", title: "G", items: [{ title: "Bad", due: "2026-02-31T00:00:00Z" }] })?.tasks[0].schedule).toEqual({ kind: "none" });

    const t0 = performance.now();
    expect(todoistRepeat("every mon" + "andmon".repeat(30) + "!")).toBeNull();
    expect(performance.now() - t0).toBeLessThan(50);
    expect(todoistRepeat("every day at 9:99")).toBeNull();

    expect(parseTodoist("\uFEFF{invalid json", "T")).toBeNull();
    const withHugeDur = parseTodoist(
      JSON.stringify({ projects: [{ id: "1", name: "P" }], items: [{ id: "i1", project_id: "1", content: "X", duration: { amount: 1e15, unit: "minute" }, due: { date: "2026-03-01 09:00" } }] }),
      "T",
    );
    expect(withHugeDur?.tasks[0].durationMin).toBeNull();
  });

  it("reminders: quit/limit habit reminders fire; digestBetween excludes waitingNow", () => {
    const quitHabit: Habit = {
      id: "h1",
      name: "No sugar",
      icon: "",
      color: "#000",
      groupId: null,
      goal: { kind: "quit" },
      frequency: { kind: "daily" },
      reminders: ["09:00"],
      startDate: "2026-03-01",
      archived: false,
      sortOrder: 0,
      createdAt: "2026-03-01T00:00:00.000Z",
    };
    const fires = remindersBetween([], [quitHabit], () => new Map(), atLocalTime("2026-03-02", "08:00"), atLocalTime("2026-03-02", "10:00"), "24h", 1);
    expect(fires).toHaveLength(1);

    const waitingTask = vmOf(baseTask({ schedule: { kind: "day", date: "2026-03-02" }, waiting: { kind: "person", who: "Alex", followUp: "2026-03-10" } }));
    const digest = digestBetween([waitingTask], "09:00", atLocalTime("2026-03-02", "08:00"), atLocalTime("2026-03-02", "10:00"));
    expect(digest).toHaveLength(0);
  });

  it("popout & taskViews: Waiting popout includes waiting tasks; someday + due follow-up appears in Today", () => {
    const waitingTask = vmOf(baseTask({ id: "w1", waiting: { kind: "person", who: "Alex", followUp: "2026-03-10" } }));
    expect(buildPopState("waiting", "Waiting", [waitingTask], "2026-03-05").tasks.map((t) => t.id)).toEqual(["w1"]);

    const somedayFollowUp = vmOf(baseTask({ id: "s1", schedule: { kind: "someday" }, waiting: { kind: "person", who: "Alex", followUp: "2026-03-05" } }));
    expect(inSmartList("today", somedayFollowUp, "2026-03-05")).toBe(true);
  });

  it("filter & quickAdd: preserves multi negated priorities/lists, rejects !constructor and COUNT=0", () => {
    const f = parseFilter("-!high -!low ~Work -~Home", new Date("2026-03-01T12:00:00Z"), ["Work", "Home"], 1);
    expect(f.notPriorities).toEqual([3, 1]);
    expect(f.listName).toBe("Work");
    expect(f.notLists).toEqual(["Home"]);

    const p1 = parseQuickAdd("Test !constructor", new Date("2026-03-01T12:00:00Z"));
    expect(p1.priority).toBeNull();
    const p2 = parseQuickAdd("Test daily x0", new Date("2026-03-01T12:00:00Z"));
    expect(p2.rule).toBe("FREQ=DAILY");
  });

  it("focus: advance on stopwatch is a no-op", () => {
    const sw = start("stopwatch", "t1", 1000);
    const res = advance(sw, 65_000, DEFAULT_POMODORO, "s1");
    expect(res.state).toEqual(sw);
    expect(res.session).toBeNull();
  });

  it("periodStats, dayLoad, setupPlan, study, habits, templates, folders, order edge cases", () => {
    // periodStats: Mar 31 prev range clamped to Feb 28 (doesn't overlap March)
    const { prev } = periodRanges("month", "2026-03-31", 1);
    expect(prev.to).toBe("2026-02-28");

    // dayLoad: overnight window across spring-forward night (2026-03-08 in America/New_York) is 1h shorter
    expect(freeMinutes("2026-03-08", [[{ start: "23:00", end: "03:00" }], [], [], [], [], [], []], [])).toBe(240);
    expect(freeMinutes("2026-03-07", [[], [], [], [], [], [], [{ start: "23:00", end: "03:00" }]], [])).toBe(180);

    // setupPlan: afternoon `from` still places today's event on day 0
    const ev: CalendarEvent = {
      id: "e1", title: "Class", notes: "",
      schedule: { kind: "timed", start: atLocalTime("2026-03-01", "16:00").toISOString(), end: atLocalTime("2026-03-01", "17:00").toISOString() },
      spanDays: 1, color: null, countdown: null, pinned: false, recurrence: null, recurrenceParentId: null,
      source: "local", subscriptionId: null, createdAt: "2026-03-01T00:00:00.000Z", updatedAt: "2026-03-01T00:00:00.000Z", deletedAt: null,
    };
    expect(busyBlocks([ev], atLocalTime("2026-03-01", "14:00"), 7)[0]?.day).toBe(0);

    // study: per-exam sessionMin smaller than prefs.minSessionMin is respected
    const studyRes = planStudy({
      today: "2026-03-01",
      tasks: [{ id: "ex", listId: "inbox", day: "2026-03-04", plan: { kind: "plan", mode: "exam", weight: 1, targetMin: 90, sessionMin: 15, leadDays: 1, paused: false }, doneMin: 0, heldMin: 0 }],
      prefs: { ...STUDY_DEFAULTS, reviewPct: 0, minSessionMin: 25, sessionMin: 45, maxSessionMin: 60 },
      room: () => 120,
    });
    expect(studyRes.wanted.length).toBeGreaterThan(0);
    expect(studyRes.wanted.every((w) => w.minutes < 25)).toBe(true);

    // habits: pre-startDate week with pause is not met; weekTotal clamps to [startDate, today]; old startDate capped
    const h: Habit = {
      id: "h2", name: "Run", icon: "", color: "#000", groupId: null, goal: { kind: "amount", target: 10, unit: "km", period: "week" },
      frequency: { kind: "daily" }, reminders: [], startDate: "2026-03-04", pauses: [{ from: "2026-03-05", to: "2026-03-06" }],
      archived: false, sortOrder: 0, createdAt: "2026-03-04T00:00:00.000Z",
    };
    const vals = new Map([["2026-03-02", 10]]); // before startDate
    expect(isDoneOn(h, vals, "2026-02-25", 1)).toBe(false);
    expect(periodValue(h, vals, "2026-03-04", 1)).toBe(0);
    const ancient = { ...h, startDate: "1900-01-01", goal: { kind: "quit" as const }, pauses: undefined };
    expect(currentStreak(ancient, new Map(), "2026-03-04", 1).count).toBeLessThanOrEqual(10_001);
    expect(bestStreak(ancient, new Map(), "2026-03-04", 1).count).toBeLessThanOrEqual(10_001);

    // stats: sessionParts caps corrupted multi-decade sessions
    expect(sessionParts({ startAt: "1970-01-01T00:00:00.000Z", endAt: "2026-01-01T00:00:00.000Z", seconds: 3600 }).length).toBeLessThanOrEqual(367);

    // templates: enforces MAX_NODES (200) on wide trees
    const wide: Record<string, Task> = { root: baseTask({ id: "root" }) };
    for (let i = 0; i < 250; i++) wide[`c${i}`] = baseTask({ id: `c${i}`, parentId: "root", sortOrder: i });
    const tpl = templateFromTask("root", wide, () => undefined, "tpl1", "Wide");
    expect(tpl?.root.children.length).toBe(199);

    // folders: cyclic folders do not hang or overflow stack in canNest
    const cyclic = { a: { id: "a", parentId: "b" }, b: { id: "b", parentId: "a" }, c: { id: "c", parentId: null } };
    expect(canNest(cyclic, "c", "a")).toBe(false);

    // order: NaN triggers renumbering; after/before handle NaN
    expect(reorder([{ id: "a", sortOrder: Number.NaN }, { id: "b", sortOrder: 1 }], "b", 0).every((x) => Number.isFinite(x.sortOrder))).toBe(true);
    expect(after([{ id: "a", sortOrder: Number.NaN }])).toBe(0);
    expect(before([{ id: "a", sortOrder: Number.NaN }])).toBe(0);
  });
});
