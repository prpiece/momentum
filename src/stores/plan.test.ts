import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { beforeEach, describe, expect, it } from "vitest";
import { numberedParams, setDriver } from "../db/client";
import { doesntFit } from "../domain/autoPlan";
import { DEFAULT_SETTINGS } from "../domain/settings";
import { addTask, deleteTasks, replaceAll, setStatus } from "./data";
import { hydratePlan, replan, usePlan } from "./plan";
import { useSettings } from "./settings";
import { setToast, type ToastAction } from "./toast";
import { requestReplan } from "./plan";

// The real schema and write chain, as in dataDb.test.ts. Tests run in America/New_York.
const DIR = "src-tauri/migrations";
const NY = "America/New_York";
const NOW = "2026-11-30T13:00:00.000Z"; // Monday 08:00 in New York
let db: DatabaseSync;
beforeEach(() => {
  db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  for (const f of readdirSync(DIR).filter((f) => f.endsWith(".sql")).sort()) db.exec(readFileSync(`${DIR}/${f}`, "utf8"));
  setDriver(async () => ({
    select: async <T,>(sql: string, p: unknown[] = []) => db.prepare(numberedParams(sql)).all(...(p as never[])) as T,
    execute: async (sql, p = []) => ({ rowsAffected: Number(db.prepare(numberedParams(sql)).run(...(p as never[])).changes) }),
  }));
  replaceAll({ tasks: [], events: [], lists: [], folders: [], sections: [], tags: [] });
  usePlan.setState({ blocks: {}, unplaced: [], warnings: [] });
  useSettings.setState({ settings: { ...DEFAULT_SETTINGS, autoPlan: { ...DEFAULT_SETTINGS.autoPlan, on: true } } });
});
const settle = () => new Promise((r) => setTimeout(r, 30));
const rows = () => db.prepare("SELECT task_id, chunk, chunks, start_at, end_at, revision FROM plan_blocks ORDER BY start_at").all();

describe("replan (D369)", () => {
  it("does nothing while auto-plan is off", async () => {
    useSettings.setState({ settings: DEFAULT_SETTINGS });
    addTask({ title: "Essay", durationMin: 60 });
    expect(await replan(NOW, NY)).toBeNull();
    expect(rows()).toEqual([]);
  });

  it("writes the plan's blocks and keeps what doesn't fit in memory", async () => {
    const a = addTask({ title: "Essay", durationMin: 60, priority: 3 });
    const b = addTask({ title: "No duration" });
    const c = addTask({ title: "Too late", durationMin: 30, deadline: "2026-11-20" });
    await settle();
    db.exec("UPDATE sync_state SET value = '1' WHERE key = 'record'"); // signed in: writes reach the outbox
    const plan = await replan(NOW, NY);
    expect(plan?.blocks).toHaveLength(1);
    const rev = Date.parse(NOW);
    expect(rows()).toEqual([{ task_id: a.id, chunk: 1, chunks: 1, start_at: "2026-11-30T14:00:00.000Z", end_at: "2026-11-30T15:00:00.000Z", revision: rev }]);
    const { unplaced } = usePlan.getState();
    expect(unplaced.map((u) => [u.key, u.reason.kind]).sort()).toEqual([[b.id, "noDuration"], [c.id, "deadlinePassed"]].sort());
    expect(doesntFit(unplaced).map((u) => u.key)).toEqual([c.id]);
    // The outbox carries the block, so it syncs.
    const out = db.prepare("SELECT fields FROM sync_outbox WHERE tbl = 'plan_blocks'").all() as { fields: string }[];
    expect(out.map((o) => JSON.parse(o.fields))).toEqual([expect.objectContaining({ task_id: a.id, chunk: 1, revision: rev })]);
  });

  it("a second replan replaces the revision and keeps a still-valid block in place", async () => {
    const a = addTask({ title: "Essay", durationMin: 60 });
    await settle();
    await replan(NOW, NY);
    const b = addTask({ title: "Report", durationMin: 30, priority: 3 });
    await settle();
    await replan(NOW, NY);
    const all = rows() as { task_id: string; start_at: string; revision: number }[];
    expect(new Set(all.map((r) => r.revision)).size).toBe(1);
    expect(all[0].revision).toBe(Date.parse(NOW) + 1);
    // Adding a higher-priority task moves nothing already planned.
    expect(all.find((r) => r.task_id === a.id)?.start_at).toBe("2026-11-30T14:00:00.000Z");
    expect(all.find((r) => r.task_id === b.id)?.start_at).toBe("2026-11-30T15:05:00.000Z");
    // A fresh load reads the same plan back.
    usePlan.setState({ blocks: {} });
    await hydratePlan();
    expect(Object.keys(usePlan.getState().blocks)).toHaveLength(2);
  });

  it("completing or deleting a task clears its blocks", async () => {
    const a = addTask({ title: "Essay", durationMin: 60 });
    const b = addTask({ title: "Report", durationMin: 30 });
    await settle();
    await replan(NOW, NY);
    expect(rows()).toHaveLength(2);
    setStatus(a.id, "done");
    await settle();
    expect(Object.values(usePlan.getState().blocks).map((x) => x.taskId)).toEqual([b.id]);
    deleteTasks([b.id]);
    await settle();
    expect(usePlan.getState().blocks).toEqual({});
    expect(rows()).toEqual([]);
  });

  it("a rebuild that moves a block says what moved, and Undo puts the old plan back", async () => {
    const early = "2026-11-30T10:00:00.000Z"; // 05:00 in New York: the 09:00 block is outside the 2-hour freeze
    const said: { m: string; a?: ToastAction }[] = [];
    setToast((m, a) => void said.push({ m, a }));
    const a = addTask({ title: "Essay", durationMin: 60 });
    await settle();
    await replan(early, NY);
    expect(Object.values(usePlan.getState().blocks)[0].start).toBe("2026-11-30T14:00:00.000Z");
    addTask({ title: "Meeting", schedule: { kind: "timed", start: "2026-11-30T14:00:00.000Z", end: "2026-11-30T15:00:00.000Z" } });
    await settle();
    await replan(early, NY, "you re-planned");
    expect(Object.values(usePlan.getState().blocks)[0].start).not.toBe("2026-11-30T14:00:00.000Z");
    expect(said.map((x) => x.m)).toEqual(["Replanning moved Essay: you re-planned"]);
    said[0].a?.run();
    await settle();
    expect(Object.values(usePlan.getState().blocks).map((b) => [b.taskId, b.start])).toEqual([[a.id, "2026-11-30T14:00:00.000Z"]]);
  });

  it("requests within the quiet moment make one rebuild", async () => {
    addTask({ title: "Essay", durationMin: 60 });
    await settle();
    requestReplan("a task changed", 5);
    requestReplan("a task changed", 5);
    await new Promise((r) => setTimeout(r, 60));
    expect(rows()).toHaveLength(1);
  });
});
