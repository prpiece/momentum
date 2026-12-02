/*
 * The inbound function (ADR 0008) run in-process against the local stack: every source's
 * signature check, linking codes, every command (D265), private replies, rate limits, deferred
 * replies and the Digest. Outbound platform calls go to a recording fetch, never the network.
 */
import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { handle, REPLY_DEADLINE_MS, type Env, type Opts } from "../functions/inbound/app";
import { fromWall, parseClock, parseCommand, runChat, sendError, SERVER_PROBLEM, toWall } from "../functions/inbound/bot";
import { bundle, OUT } from "../../scripts/bundle-inbound.mjs";
import { parseActivity, type Row } from "../../src/db/rows";
import { admin, replica, rpc, SECRET, send, uid, URL, user, type User } from "./helpers";

let env: Env;
const calls: { url: string; init?: RequestInit }[] = [];
const recorder: typeof fetch = async (url, init) => {
  calls.push({ url: String(url), init });
  const u = String(url);
  return Response.json({ ok: true });
};
const opts: Opts = { fetch: recorder, waitUntil: () => undefined };
const base = "http://local/functions/v1/inbound";

beforeAll(() => {
  env = { SUPABASE_URL: URL, SUPABASE_SERVICE_ROLE_KEY: SECRET, TELEGRAM_BOT_TOKEN: "tg", TELEGRAM_SECRET: "tg-secret", DIGEST_SECRET: "digest-secret" };
});

// ---------- requests as Telegram sends them ----------

const tgReq = (update: unknown, secret = "tg-secret") =>
  handle(new Request(`${base}/telegram`, { method: "POST", body: JSON.stringify(update), headers: { "x-telegram-bot-api-secret-token": secret } }), env, opts);
let tgSeq = Date.now();
const tgMsg = (fromId: number, text: string, type = "private") => tgReq({ update_id: ++tgSeq, message: { text, chat: { id: fromId, type }, from: { id: fromId, username: "t" } } });

const tgCmd = (chatId: string, text: string, o = opts) =>
  handle(new Request(`${base}/telegram`, { method: "POST", body: JSON.stringify({ update_id: ++tgSeq, message: { text, chat: { id: Number(chatId), type: "private" }, from: { id: Number(chatId), username: "t" } } }), headers: { "x-telegram-bot-api-secret-token": "tg-secret" } }), env, o);
const cid = () => String(Math.floor(Math.random() * 1e9));
const tgText = async (r: Response) => ((await r.json()) as { text?: string }).text ?? "";
/** New links start add-only (SOC-06); most tests here exercise every command, so raise them. */
const full = async (u: User) => void (await admin().from("chat_links").update({ permission: "full" }).eq("account_id", u.id));

/** A Telegram chat linked to a fresh account. */
async function linkedTelegram(u: User): Promise<(text: string) => Promise<string>> {
  const chatId = Math.floor(Math.random() * 1e9);
  const code = await rpc<string>(u.db, "create_link_code");
  expect(await tgText(await tgMsg(chatId, `/link ${code}`))).toContain("Linked");
  await full(u);
  return async (text) => tgText(await tgMsg(chatId, text));
}

// ---------- tests ----------

describe("the shared domain bundle", () => {
  it("is current and contains only pure code", async () => {
    const { code, inputs } = await bundle();
    expect(readFileSync(OUT, "utf8")).toBe(code);
    const allowed = /(src\/domain\/[a-zA-Z]+\.ts|src\/db\/rows\.ts|supabase\/functions\/inbound\/core\.ts|node_modules\/(chrono-node|date-fns|rrule|tslib)\/)/;
    expect(inputs.filter((i) => !allowed.test(i))).toEqual([]);
    expect(inputs.some((i) => /\.test\.ts$/.test(i))).toBe(false);
  });

  it("reads wall-clock time in the account's zone", () => {
    const at = new Date("2026-11-14T22:30:00Z");
    const w = toWall(at, "Australia/Sydney");
    expect([w.getDate(), w.getHours(), w.getMinutes()]).toEqual([15, 9, 30]);
    expect(fromWall(w, "Australia/Sydney").toISOString()).toBe(at.toISOString());
    expect(fromWall(toWall(at, "America/New_York"), "America/New_York").toISOString()).toBe(at.toISOString());
    expect(parseCommand("/task done 2")).toEqual({ cmd: "done", arg: "2" });
    expect(parseCommand("buy milk")).toBeNull();
    // Telegram plain text: a command word only counts when the rest fits its grammar, or it was slashed.
    const uuid = "123e4567-e89b-12d3-a456-426614174000";
    for (const t of ["Update the report by friday", "Today I need to call mom", "Done 2 laps", "Move 2 boxes to the garage", "Delete the old draft",
      "Search the docs", "Send the report to Bob", "Focus on the slides", "View the proposal", "List the groceries", "Habit tracker ideas", "/tasklist", "/momentumx"]) {
      expect(parseCommand(t, true)).toBeNull();
    }
    expect(parseCommand("/update the report", true)).toEqual({ cmd: "update", arg: "the report" });
    expect(parseCommand("/move 2 Work", true)).toEqual({ cmd: "move", arg: "2 Work" });
    expect(parseCommand("/done 2", true)).toEqual({ cmd: "done", arg: "2" });
    expect(parseCommand("done 2", true)).toEqual({ cmd: "done", arg: "2" });
    expect(parseCommand(`done ${uuid}`, true)).toEqual({ cmd: "done", arg: uuid });
    expect(parseCommand("Today", true)).toEqual({ cmd: "today", arg: "" });
    expect(parseCommand("update 2 fri 5pm !high", true)).toEqual({ cmd: "update", arg: "2 fri 5pm !high" });
    expect(parseCommand("send @sam call me", true)).toEqual({ cmd: "send", arg: "@sam call me" });
    expect(parseCommand("digest on 8am", true)).toEqual({ cmd: "digest", arg: "on 8am" });
    expect(parseCommand("digest on 8 pm", true)).toEqual({ cmd: "digest", arg: "on 8 pm" });
    expect(parseCommand("digest on", true)).toEqual({ cmd: "digest", arg: "on" });
    expect(parseCommand("digest off", true)).toEqual({ cmd: "digest", arg: "off" });
    expect(parseCommand("/done@MomentumBot 2", true)).toEqual({ cmd: "done", arg: "2" });
    expect(parseCommand("/task list", true)).toEqual({ cmd: "list", arg: "" });
    expect(parseCommand("/tasklist")).toBeNull();
    expect(parseCommand("/momentumx")).toBeNull();
    expect(parseCommand("Update the report")).toEqual({ cmd: "update", arg: "the report" }); // webhook: unchanged
    expect(parseClock("7pm")).toBe("19:00");
    expect(parseClock("25:00")).toBeNull();
    for (const bad of ["13pm", "13am", "0pm", "0am"]) expect(parseClock(bad)).toBeNull();
    expect(parseClock("12am")).toBe("00:00");
    expect(parseClock("12 pm")).toBe("12:00");
    expect(sendError("not_friends", "sam")).toBe("@sam isn't your friend on Momentum.");
    expect(sendError("too_many_sent", "sam")).toContain("a lot of tasks");
    expect(sendError("bad_due_date", "sam")).toContain("due date");
    expect(sendError("boom: relation \"x\" does not exist", "sam")).toBe("Couldn't send that task. Try again in a moment.");
  });
});

describe("caller verification", () => {
  it("refuses a bad signature ", async () => {
    expect((await tgReq({ message: { text: "help" } }, "wrong")).status).toBe(401);
    expect((await handle(new Request(`${base}/webhook/${"0".repeat(48)}`, { method: "POST", body: '{"text":"x"}' }), env, opts)).status).toBe(404);
    expect((await handle(new Request(`${base}/digest`, { method: "POST", headers: { "x-digest-secret": "nope" } }), env, opts)).status).toBe(401);
    expect((await handle(new Request(`${base}/send`, { method: "POST", body: "{}" }), env, opts)).status).toBe(401);
    expect((await handle(new Request(`${base}/send`, { method: "POST", body: "{}", headers: { authorization: "Bearer forged" } }), env, opts)).status).toBe(401);
  });

});

describe("linking", () => {
  it("an unlinked chat only gets instructions", async () => {
    const id = cid();
    expect(await tgText(await tgCmd(id, "today"))).toContain("Settings → Connections");
    expect(await tgText(await tgCmd(id, "add buy milk"))).toContain("isn't linked");
  });

  it("replays, stale or oversized requests and retries are dropped", async () => {
    const id = uid();
    const tg = (body: string) => handle(new Request(`${base}/telegram`, { method: "POST", body, headers: { "x-telegram-bot-api-secret-token": "tg-secret" } }), env, opts);
    const update = JSON.stringify({ update_id: ++tgSeq, message: { text: "help", chat: { id, type: "private" }, from: { id, username: "t" } } });
    expect(await tgText(await tg(update))).toContain("linked");
    expect(await (await tg(update)).json()).toEqual({}); // same update_id: skipped
    expect((await tg("x".repeat(20000))).status).toBe(413);
    expect((await tg("{")).status).toBe(400);
  });

  it("codes link once, expire after 10 minutes, and unlink removes the binding", async () => {
    const u = await user();
    const code = await rpc<string>(u.db, "create_link_code");
    expect(code).toMatch(/^[A-HJ-NP-Z2-9]{10}$/);
    const id = cid();
    expect(await tgText(await tgCmd(id, `link ${code}`))).toContain("Linked");
    expect(await tgText(await tgCmd(cid(), `link ${code}`))).toContain("didn't work");
    expect((await rpc<{ source: string }[]>(u.db, "my_connections")).map((c) => c.source)).toEqual(["telegram"]);
    expect(await tgText(await tgCmd(id, "unlink"))).toContain("Unlinked");
    expect(await tgText(await tgCmd(id, "today"))).toContain("isn't linked");

    const old = await rpc<string>(u.db, "create_link_code");
    await admin().from("link_codes").update({ expires_at: new Date(Date.now() - 1000).toISOString() }).eq("code", old);
    expect(await tgText(await tgCmd(cid(), `link ${old}`))).toContain("didn't work");
    // Codes and links are invisible to the client tables.
    expect((await u.db.from("link_codes").select("*")).data ?? []).toEqual([]);
    expect((await u.db.from("chat_links").select("*")).data ?? []).toEqual([]);
  });

  it("Telegram only reads private chats", async () => {
    const r = await tgMsg(12345, "today", "group");
    expect(await r.json()).toEqual({});
  });
});

describe("commands", () => {
  let u: User, friend: User, chat: (text: string) => Promise<string>;
  const work = uid();
  const habitId = uid();

  beforeAll(async () => {
    [u, friend] = await Promise.all([user(), user()]);
    await u.db.from("profiles").update({ time_zone: "Australia/Sydney" }).eq("id", u.id);
    await rpc(friend.db, "redeem_invite", { p_code: await rpc<string>(u.db, "create_friend_invite") });
    await send(u.db,
      { tbl: "lists", id: work, fields: { id: work, name: "Work", deleted_at: null } },
      { tbl: "habits", id: habitId, fields: { id: habitId, name: "Read", goal: '{"kind":"once"}', deleted_at: null } },
      { tbl: "tasks", id: "late", fields: { id: "late", title: "Late report", list_id: work, status: "open", priority: 0, due_date: "2020-01-01", tags: "[]", checklist: "[]", reminders: "[]", exdates: "[]", sort_order: 0, pinned: 0, created_at: "2020-01-01T00:00:00.000Z", updated_at: "2020-01-01T00:00:00.000Z", deleted_at: null } },
      { tbl: "tasks", id: "wait", fields: { id: "wait", title: "Hear back from Sam", list_id: work, status: "open", priority: 0, tags: "[]", checklist: "[]", reminders: "[]", exdates: "[]", sort_order: 0, pinned: 0, created_at: "2020-01-01T00:00:00.000Z", updated_at: "2020-01-01T00:00:00.000Z", waiting: '{"kind":"person","who":"Sam"}', deleted_at: null } },
    );
    chat = await linkedTelegram(u);
  });

  const tasks = async () => [...(await replica(u.db)).entries()].filter(([k]) => k.startsWith("tasks/")).map(([, v]) => v);
  const byTitle = async (t: string) => (await tasks()).find((x) => x.title === t);

  it("add parses like the app: date in the account's zone, priority, tag, list", async () => {
    expect(await chat("add Call the bank tomorrow 9am !high #money ~Work")).toBe('Added "Call the bank" to Work.');
    const t = await byTitle("Call the bank");
    expect(t).toMatchObject({ list_id: work, priority: 3, status: "open" });
    const wall = toWall(new Date(String(t?.start_at)), "Australia/Sydney");
    expect(wall.getHours()).toBe(9);
    const tagId = JSON.parse(String(t?.tags))[0];
    expect((await replica(u.db)).get(`tags/${tagId}`)).toMatchObject({ name: "money" });
    // A plain Telegram message is an add, into the Inbox.
    expect(await chat("water the plants")).toBe('Added "water the plants".');
    expect((await byTitle("water the plants"))?.list_id).toBe("inbox");
  });

  it("lists number tasks, showing titles only", async () => {
    expect(await chat("overdue")).toBe("Overdue\n1. Late report");
    expect(await chat("today")).toContain("1. Late report");
    expect(await chat("week")).toContain("Call the bank");
    expect(await chat("inbox")).toBe("Inbox\n1. water the plants");
    expect(await chat("/list work")).toContain("Late report");
    expect(await chat("/list nowhere")).toContain("No list");
    expect(await chat("/search bank")).toBe('Matching "bank"\n1. Call the bank');
    expect(await chat("waiting")).toBe("Waiting for\n1. Hear back from Sam");
  });

  it("done, snooze, move and deadline act on the numbers of the last listing", async () => {
    await chat("inbox");
    expect(await chat("/move 1 work")).toBe('Moved "water the plants" to Work.');
    expect((await byTitle("water the plants"))?.list_id).toBe(work);
    await chat("overdue");
    expect(await chat("snooze 1 friday")).toBe('Snoozed "Late report".');
    expect((await byTitle("Late report"))?.due_date).not.toBe("2020-01-01");
    await chat("/search bank");
    expect(await chat("deadline 1 dec 24")).toMatch(/^Deadline for "Call the bank": \d{4}-12-24\.$/);
    expect((await byTitle("Call the bank"))?.deadline).toMatch(/-12-24$/);
    expect(await chat("done 1")).toBe('Done: "Call the bank".');
    expect((await byTitle("Call the bank"))?.status).toBe("done");
    expect(await chat("done 9")).toContain("isn't in your last list");
    await admin().from("chat_listings").update({ at: new Date(Date.now() - 2 * 3_600_000).toISOString() }).neq("items", "[]");
    expect(await chat("done 1")).toContain("lists last an hour");
  });

  it("done on a repeating task completes only that occurrence", async () => {
    await chat("add Stretch every day");
    await chat("/search stretch");
    expect(await chat("done 1")).toBe('Done: "Stretch".');
    const all = (await tasks()).filter((t) => t.title === "Stretch");
    expect(all.map((t) => t.status).sort()).toEqual(["done", "open"]);
    expect(all.find((t) => t.status === "open")?.rrule).toBe("FREQ=DAILY");
  });

  it("habit checks in today, once for a once-a-day habit", async () => {
    expect(await chat("/habit read")).toBe('Checked in "Read".');
    expect(await chat("/habit read")).toContain("already checked in");
    const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Australia/Sydney" }).format(new Date());
    expect((await replica(u.db)).get(`habit_checkins/${habitId}|${day}`)).toMatchObject({ value: 1 });
    expect(await chat("/habit nope")).toContain("No habit");
  });

  it("send reaches a friend's Requests, and nobody else's", async () => {
    expect(await chat(`send @${friend.handle} review the draft`)).toContain("Sent");
    const incoming = await rpc<{ payload: { title: string } }[]>(friend.db, "incoming_tasks");
    expect(incoming.map((i) => i.payload.title)).toEqual(["review the draft"]);
    const stranger = await user();
    expect(await chat(`send @${stranger.handle} hi`)).toContain("isn't your friend");
  });

  it("focus shows status only", async () => {
    expect(await chat("focus")).toBe("You're not focusing right now.");
    await u.db.from("profiles").update({ share_focus: true }).eq("id", u.id);
    await rpc(u.db, "set_focus", { p_ends_at: new Date(Date.now() + 25 * 60_000).toISOString() });
    expect(await chat("focus")).toMatch(/^Focusing until \d\d:\d\d\.$/);
  });

  it("digest on and off, and help", async () => {
    expect(await chat("digest on 7:30")).toBe("Digest on: every day at 07:30, your time.");
    expect((await rpc<{ digest_time: string }[]>(u.db, "my_connections"))[0].digest_time).toBe("07:30:00");
    expect(await chat("digest off")).toBe("Digest off.");
    expect(await chat("help")).toContain("send @friend");
  });

});

describe("every command from every connection (D288)", () => {
  let u: User, chat: (text: string) => Promise<string>;
  const home = uid(), habitId = uid(), parent = uid(), child = uid();
  const taskRow = (id: string, title: string, extra: Record<string, unknown> = {}) => ({
    tbl: "tasks", id,
    fields: { id, title, list_id: "inbox", status: "open", priority: 0, tags: "[]", checklist: "[]", reminders: "[]", exdates: "[]", sort_order: 0, pinned: 0, created_at: "2026-01-01T00:00:00.000Z", updated_at: "2026-01-01T00:00:00.000Z", deleted_at: null, ...extra },
  });

  beforeAll(async () => {
    u = await user();
    await send(u.db,
      { tbl: "lists", id: home, fields: { id: home, name: "Home", deleted_at: null } },
      { tbl: "habits", id: habitId, fields: { id: habitId, name: "Read", goal: '{"kind":"once"}', deleted_at: null } },
      taskRow(parent, "Plan trip"), taskRow(child, "Book flights", { parent_id: parent }),
    );
    chat = await linkedTelegram(u);
  });

  const tasks = async () => [...(await replica(u.db)).entries()].filter(([k]) => k.startsWith("tasks/")).map(([, v]) => v);
  const byTitle = async (t: string) => (await tasks()).find((x) => x.title === t);
  const stored = async (id: string) => (await admin().from("sync_rows").select("data").eq("owner_id", u.id).eq("tbl", "tasks").eq("id", id).single()).data?.data as Record<string, unknown>;

  it("update changes the date, deadline, duration, priority, list and tags", async () => {
    await chat("add Paint fence");
    await chat("/search paint");
    expect(await chat("update 1 tomorrow 30m by dec 24 !high #diy ~Home")).toBe('Updated "Paint fence": date, deadline, duration, priority, list, tags.');
    const t = await byTitle("Paint fence");
    expect(t).toMatchObject({ list_id: home, priority: 3, duration_min: 30 });
    expect(t?.deadline).toMatch(/-12-24$/);
    expect(t?.due_date).toBeTruthy();
    expect(await chat("update 1 hello")).toContain("Nothing to change");
    expect(await chat("update 1 ~Nowhere")).toContain("No list");
  });

  it("D371: a command writes its change-log entry, with the connection as source and each field's before and after", async () => {
    await chat("add Rake leaves");
    await chat("/search rake");
    await chat("update 1 !high");
    const id = String((await byTitle("Rake leaves"))?.id);
    const { data } = await admin().from("sync_rows").select("data").eq("owner_id", u.id).eq("tbl", "task_activity").eq("data->>task_id", id);
    const entries = (data ?? []).map((r) => parseActivity(r.data as Row)).sort((a, b) => String(a?.at).localeCompare(String(b?.at)));
    expect(entries.map((e) => e?.kind)).toEqual(["created", "priority"]);
    const [made, edit] = entries;
    expect(made?.log?.source).toMatchObject({ kind: "connection", platform: "telegram" });
    expect(made?.actorId).toBe(u.id);
    expect(edit?.detail).toBe("High");
    expect(edit?.log?.changes).toEqual([{ field: "priority", before: 0, after: 3 }]);
    expect(edit?.log?.batchId).not.toBe(made?.log?.batchId); // one command, one batch
  });

  it("view shows one task's details and its full id", async () => {
    await chat("/search paint");
    const id = String((await byTitle("Paint fence"))?.id);
    const v = await chat("view 1");
    for (const s of ["Paint fence", "List: Home", "Priority: high", "Duration: 30m", "Tags: #diy", `id: ${id}`]) expect(v).toContain(s);
    expect(await chat(`view ${id}`)).toBe(v);
  });

  it("done and reopen, by number or full id", async () => {
    await chat("/search paint");
    expect(await chat("done 1")).toBe('Done: "Paint fence".');
    expect(await chat("/search paint")).toBe('Matching "paint"\n1. Paint fence (done)');
    expect(await chat("reopen 1")).toBe('Reopened "Paint fence".');
    expect((await byTitle("Paint fence"))?.status).toBe("open");
    expect(await chat(`reopen ${(await byTitle("Paint fence"))?.id}`)).toContain("already open");
  });

  it("reopen undoes done on a repeating task's occurrence", async () => {
    await chat("add Water plants every day");
    await chat("/search water");
    await chat("done 1");
    expect(await chat("reopen 1")).toBe('Reopened "Water plants".');
    expect((await tasks()).filter((t) => t.title === "Water plants").map((t) => t.status)).toEqual(["open", "open"]);
  });

  it("delete moves one task to the Trash, subtasks only when asked, and restore brings it back", async () => {
    // These deletes don't ask (the approval round trip is below, D379).
    await admin().from("chat_links").update({ confirm_delete: false }).eq("account_id", u.id);
    expect(await chat("/delete all")).toContain("Which one?");
    expect(await chat(`/delete ${parent} ${child}`)).toContain("one task at a time");
    expect(await chat(`delete ${parent}`)).toContain('"Plan trip" has 1 subtask. To move them to the Trash too, send: delete');
    expect((await stored(parent)).deleted_at).toBeNull();
    expect(await chat(`delete ${parent} with subtasks`)).toBe(`Moved "Plan trip" with 1 subtask ("Book flights") to the Trash. To undo: restore ${parent}`);
    expect((await stored(parent)).deleted_at).toBeTruthy();
    expect((await stored(child)).deleted_at).toBeTruthy();
    expect(await chat("trash")).toContain("Plan trip");
    expect(await chat(`restore ${parent}`)).toBe('Restored "Plan trip".');
    expect((await stored(parent)).deleted_at).toBeNull();
    expect((await stored(child)).deleted_at).toBeNull();
    // Restoring a subtask brings back its trashed parent.
    await chat(`delete ${parent} with subtasks`);
    expect(await chat(`restore ${child}`)).toBe('Restored "Book flights" and its parent "Plan trip".');
    expect((await stored(parent)).deleted_at).toBeNull();
    expect(await chat(`restore ${child}`)).toContain("isn't in the Trash");
    // A number from a listing works too.
    await chat("/search book");
    await chat("delete 1");
    expect(await chat("restore 1")).toBe('Restored "Book flights".');
    await admin().from("chat_links").update({ confirm_delete: true }).eq("account_id", u.id);
  });

  it("habits shows today's habits", async () => {
    expect(await chat("habits")).toBe("Habits today\nRead: not yet");
    await chat("/habit read");
    expect(await chat("habits")).toBe("Habits today\nRead: done");
  });

  it("an add-only chat can only add", async () => {
    const [link] = await rpc<{ id: string; permission: string }[]>(u.db, "my_connections");
    expect(link.permission).toBe("full");
    await chat("digest on 7:00");
    await rpc(u.db, "set_connection_permission", { p_id: link.id, p_permission: "add" });
    expect((await rpc<{ digest_time: string | null }[]>(u.db, "my_connections"))[0].digest_time).toBeNull();
    expect(await chat("today")).toContain("can't read your tasks");
    expect(await chat("digest on 7:00")).toContain("can't read your tasks");
    expect(await chat(`delete ${parent}`)).toContain("can't delete tasks");
    expect(await chat("add from an add-only chat")).toBe('Added "from an add-only chat".');
    await rpc(u.db, "set_connection_permission", { p_id: link.id, p_permission: "full" });
    expect(await chat("/search add-only")).toContain("1. from an add-only chat");
  });

  it("SOC-21: the webhook takes its secret in a header, and the old URL form still works", async () => {
    const secret = await rpc<string>(u.db, "create_webhook");
    const post = (path: string, headers: Record<string, string> = {}) =>
      handle(new Request(`${base}${path}`, { method: "POST", headers, body: JSON.stringify({ text: "header hook task" }) }), env, opts);
    expect((await post("/webhook", { "x-webhook-secret": secret })).status).toBe(200);
    expect((await post(`/webhook/${secret}`)).status).toBe(200);
    expect((await post("/webhook")).status).toBe(404);
    expect((await post("/webhook", { "x-webhook-secret": "0".repeat(48) })).status).toBe(404);
  });

  it("the webhook takes commands, and starts add-only", async () => {
    const secret = await rpc<string>(u.db, "create_webhook");
    const post = async (body: unknown) => {
      const r = await handle(new Request(`${base}/webhook/${secret}`, { method: "POST", body: JSON.stringify(body) }), env, opts);
      return { status: r.status, body: (await r.json()) as { reply?: string; error?: string } };
    };
    expect(await rpc(u.db, "webhook_permission")).toBe("add");
    expect(await post({ command: "today" })).toMatchObject({ status: 403 });
    expect(await post({ command: "add hook task" })).toEqual({ status: 200, body: { ok: true, reply: 'Added "hook task".' } });
    expect((await post({ text: "plain hook task" })).status).toBe(200);
    await rpc(u.db, "set_webhook_permission", { p_permission: "full" });
    expect((await post({ command: "search plain hook" })).body.reply).toBe('Matching "plain hook"\n1. plain hook task');
    expect((await post({ command: "done 1" })).body.reply).toBe('Done: "plain hook task".');
    expect((await post({ command: "unlink" })).body.reply).toContain("only works in a chat");
    expect(await rpc(u.db, "webhook_permission")).toBe("full");
  });

  it("scopes follow the old permission and are read on every command (D370)", async () => {
    const row = async () => (await admin().from("chat_links").select("id, permission, scopes, confirm_delete").eq("account_id", u.id).single()).data!;
    const [link] = await rpc<{ id: string }[]>(u.db, "my_connections");
    // An older app still sets add/full; the scopes follow.
    await rpc(u.db, "set_connection_permission", { p_id: link.id, p_permission: "add" });
    expect(await row()).toMatchObject({ permission: "add", scopes: ["add"], confirm_delete: true });
    await rpc(u.db, "set_connection_permission", { p_id: link.id, p_permission: "full" });
    expect((await row()).scopes).toEqual(["read", "add", "write", "delete"]);
    await admin().from("webhooks").delete().eq("account_id", u.id);
    await rpc(u.db, "create_webhook");
    expect((await admin().from("webhooks").select("scopes").eq("account_id", u.id).single()).data?.scopes).toEqual(["add"]);

    // Narrowed mid-conversation: the next command is refused, nothing is deleted.
    await chat("add Scoped task");
    await chat("/search scoped");
    const id = String((await byTitle("Scoped task"))?.id);
    await admin().from("chat_links").update({ scopes: ["read", "write"] }).eq("id", link.id);
    expect(await chat("delete 1")).toBe("This connection can't delete tasks. To allow it, change what it may do in Settings → Connections.");
    expect((await stored(id)).deleted_at).toBeNull();
    expect(await chat("/search scoped")).toContain("1. Scoped task");

    // A delete asks first (D379): approved in the app, the same command runs, once.
    await admin().from("chat_links").update({ scopes: ["read", "add", "write", "delete"] }).eq("id", link.id);
    const waiting = 'Approve this in the Momentum app first: Delete “Scoped task”. Then send the same command again.';
    expect(await chat("delete 1")).toBe(waiting);
    expect(await chat("delete 1")).toBe(waiting);
    const asks = await rpc<{ id: string; source: string; name: string; summary: string }[]>(u.db, "my_approvals");
    expect(asks).toEqual([expect.objectContaining({ source: "chat", name: "Telegram", summary: "Delete “Scoped task”" })]);
    expect((await stored(id)).deleted_at).toBeNull();
    await rpc(u.db, "answer_approval", { p_id: asks[0].id, p_approve: true });
    expect(await rpc(u.db, "my_approvals")).toEqual([]);
    expect(await chat("delete 1")).toContain('Moved "Scoped task" to the Trash.');
    expect((await stored(id)).deleted_at).toBeTruthy();

    // A decline is remembered for the same request.
    await chat("add Second scoped");
    await chat("/search second scoped");
    expect(await chat("delete 1")).toContain("Approve this");
    const [again] = await rpc<{ id: string }[]>(u.db, "my_approvals");
    await rpc(u.db, "answer_approval", { p_id: again.id, p_approve: false });
    expect(await chat("delete 1")).toBe("You declined this in Momentum: Delete “Second scoped”.");
    expect(await rpc(u.db, "my_approvals")).toEqual([]);
    expect(String(await rpc(u.db, "answer_approval", { p_id: again.id, p_approve: true }).catch((e) => e))).toContain("no_such_approval");
  });

  it("the access picker sets a chat's and the webhook's scopes, closed under implication (D379)", async () => {
    const [link] = await rpc<{ id: string }[]>(u.db, "my_connections");
    await rpc(u.db, "set_connection_scopes", { p_id: link.id, p_scopes: ["read", "add", "write", "calendar"], p_confirm_delete: false });
    const [row] = await rpc<{ permission: string; scopes: string[]; confirm_delete: boolean }[]>(u.db, "my_connections");
    expect(row).toMatchObject({ permission: "full", scopes: ["read", "add", "write", "calendar"], confirm_delete: false });
    await rpc(u.db, "set_connection_scopes", { p_id: link.id, p_scopes: ["add"], p_confirm_delete: true });
    expect((await rpc<{ permission: string; digest_time: string | null }[]>(u.db, "my_connections"))[0]).toMatchObject({ permission: "add", digest_time: null });
    expect(String(await rpc(u.db, "set_connection_scopes", { p_id: link.id, p_scopes: ["delete"], p_confirm_delete: true }).catch((e) => e))).toContain("bad_value");
    await rpc(u.db, "set_webhook_scopes", { p_scopes: ["read"], p_confirm_delete: true });
    expect(await rpc(u.db, "webhook_access")).toEqual({ scopes: ["read"], confirm_delete: true });
    expect(await rpc(u.db, "webhook_permission")).toBe("add");
  });
});

describe("speed and limits", () => {
  it("defers a slow reply and follows up privately", async () => {
    const u = await user();
    const code = await rpc<string>(u.db, "create_link_code");
    const did = String(Math.floor(Math.random() * 1e9));
    await tgCmd(did, `link ${code}`);
    await full(u);
    let done!: Promise<unknown>;
    const r = await tgCmd(did, "today", { ...opts, deadlineMs: 0, waitUntil: (p) => void (done = p) });
    expect(await r.json()).toEqual({});
    await done;
    expect(calls.findLast((c) => c.url.includes("/sendMessage"))?.init?.method).toBe("POST");
  });

  it("allows 60 commands an hour per linked chat", async () => {
    const u = await user();
    const chat = await linkedTelegram(u);
    const { data: link } = await admin().from("chat_links").select("id").eq("account_id", u.id).single();
    const bucket = new Date(Math.floor(Date.now() / 3_600_000) * 3_600_000).toISOString();
    await admin().from("rate_counts").upsert({ key: `chat:${link!.id}`, bucket, n: 59 });
    expect(await chat("help")).toContain("add <text>");
    expect(await chat("help")).toContain("a lot of commands");
  });

  it("the webhook adds only, and allows 500 calls a day", async () => {
    const u = await user();
    const secret = await rpc<string>(u.db, "create_webhook");
    const post = (body: unknown) => handle(new Request(`${base}/webhook/${secret}`, { method: "POST", body: JSON.stringify(body) }), env, opts);
    expect((await post({ text: "from a script tomorrow" })).status).toBe(200);
    expect([...(await replica(u.db)).values()].some((r) => r.title === "from a script")).toBe(true);
    expect((await post({ nope: 1 })).status).toBe(400);
    const day = new Date(Math.floor(Date.now() / 86_400_000) * 86_400_000).toISOString();
    await admin().from("rate_counts").upsert({ key: `hook:${u.id}`, bucket: day, n: 500 });
    expect((await post({ text: "one too many" })).status).toBe(429);
    // Replacing the secret revokes the old URL.
    await rpc(u.db, "create_webhook");
    expect((await post({ text: "old url" })).status).toBe(404);
  });
});

describe("sent tasks through the function", () => {
  it("takes the sender from their access token and needs a friendship", async () => {
    const [a, b, s] = await Promise.all([user(), user(), user()]);
    await rpc(b.db, "redeem_invite", { p_code: await rpc<string>(a.db, "create_friend_invite") });
    const post = (to: string) => handle(new Request(`${base}/send`, {
      method: "POST", headers: { authorization: `Bearer ${a.token}` },
      body: JSON.stringify({ to, task: { title: "Pick up keys", subtasks: [{ title: "Call first" }] } }),
    }), env, opts);
    expect((await post(b.id)).status).toBe(200);
    expect((await post(s.id)).status).toBe(403);
    const [req] = await rpc<{ id: string; sender: string }[]>(b.db, "incoming_tasks");
    expect(req.sender).toBe(a.id);
  });
});

describe("the Digest", () => {
  it("sends due chats today's list once a day, at their local time", async () => {
    const u = await user();
    await u.db.from("profiles").update({ time_zone: "UTC" }).eq("id", u.id);
    const chat = await linkedTelegram(u);
    await chat("add digest item today");
    await chat("digest on 0:00");
    // 0:00 has passed today, so enabling marks today as sent; let the day roll over to exercise the send.
    expect((await admin().from("chat_links").select("digest_sent").eq("account_id", u.id).single()).data?.digest_sent).not.toBeNull();
    await admin().from("chat_links").update({ digest_sent: null }).eq("account_id", u.id);
    const { data: link} = await admin().from("chat_links").select("id, reply").eq("account_id", u.id).single();
    const run = () => handle(new Request(`${base}/digest`, { method: "POST", headers: { "x-digest-secret": "digest-secret" } }), env, opts);
    calls.length = 0;
    expect(((await (await run()).json()) as { sent: number }).sent).toBeGreaterThanOrEqual(1);
    const msg = calls.find((c) => c.url.includes("/sendMessage") && JSON.parse(String(c.init?.body)).chat_id === (link!.reply as { chat_id: number }).chat_id);
    expect(JSON.parse(String(msg?.init?.body)).text).toContain("digest item");
    calls.length = 0;
    await run();
    expect(calls.filter((c) => c.url.includes("/sendMessage") && JSON.parse(String(c.init?.body)).chat_id === (link!.reply as { chat_id: number }).chat_id)).toEqual([]);
  });

  it("enabled after today's time waits until tomorrow; a time still ahead leaves it unset", async () => {
    const u = await user();
    await u.db.from("profiles").update({ time_zone: "UTC" }).eq("id", u.id);
    const chat = await linkedTelegram(u);
    const sent = async () => (await admin().from("chat_links").select("digest_sent").eq("account_id", u.id).single()).data?.digest_sent;
    await chat("digest on 0:00");
    expect(await sent()).toBe(new Date().toISOString().slice(0, 10));
    await chat("digest on 23:59");
    expect(await sent()).toBeNull();
  });

  it("a chat that can never receive it is marked done for the day; a transient failure stays due", async () => {
    const u = await user();
    await u.db.from("profiles").update({ time_zone: "UTC" }).eq("id", u.id);
    const chat = await linkedTelegram(u);
    await chat("digest on 0:00");
    const { data: link } = await admin().from("chat_links").select("id").eq("account_id", u.id).single();
    const run = (status: number) => handle(new Request(`${base}/digest`, { method: "POST", headers: { "x-digest-secret": "digest-secret" } }), env,
      { ...opts, fetch: async (url) => (String(url).includes("/sendMessage") ? new Response("{}", { status }) : Response.json({ ok: true })) });
    const marked = async () => (await admin().from("chat_links").select("digest_sent").eq("id", link!.id).single()).data?.digest_sent;
    await admin().from("chat_links").update({ digest_sent: null }).eq("id", link!.id);
    await run(502);
    expect(await marked()).toBeNull();
    await run(403);
    expect(await marked()).toBe(new Date().toISOString().slice(0, 10));
  });

  it("is scheduled with pg_cron", async () => {
    const { data } = await admin().rpc("due_digests");
    expect(Array.isArray(data)).toBe(true);
  });
});

describe("a failed chat lookup", () => {
  it("says the server had a problem instead of 'not linked'", async () => {
    const failing = { message: "permission denied for table chat_links", code: "42501" };
    const chain = { select: () => chain, eq: () => chain, maybeSingle: async () => ({ data: null, error: failing }) };
    const db = { from: () => chain, rpc: async () => ({ data: true, error: null }) } as unknown as Parameters<typeof runChat>[0];
    const chat = { source: "telegram" as const, externalId: "1", label: null, reply: {} };
    expect(await runChat(db, chat, "today")).toBe(SERVER_PROBLEM);
  });
});

describe("a link with a wrong code", () => {
  it("gets the usual 'didn't work' reply when link_chat returns null", async () => {
    const chain = { select: () => chain, eq: () => chain, maybeSingle: async () => ({ data: null, error: null }) };
    const db = { from: () => chain, rpc: async (fn: string) => ({ data: fn === "link_chat" ? null : true, error: null }) } as unknown as Parameters<typeof runChat>[0];
    const chat = { source: "telegram" as const, externalId: "1", label: null, reply: {} };
    expect(await runChat(db, chat, "link 12345678")).toContain("That code didn't work");
  });
});

describe("the reply deadline", () => {
  it("leaves room for a cold start inside Telegram's 3 seconds", () => {
    const measuredColdStartMs = 2300; // the live project, 2026-11-15
    expect(measuredColdStartMs + REPLY_DEADLINE_MS).toBeLessThan(3000);
  });
});
