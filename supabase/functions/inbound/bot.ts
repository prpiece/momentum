/*
 * The personal webhook (PLAN D265, D288, D394). `{"tool", "args"}` runs an agent tool, the same code the hosted MCP server runs
 * (_shared/agentTools.ts); `{"command"}` and `{"text"}` are thin wrappers that map text onto those tool calls. Every write lands
 * in the account's own records through `server_write`, so its devices pull it like any synced change. Runs in Deno (the Edge
 * Function) and in Node (the server tests).
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import * as core from "./core.bundle.js";
import { AgentError, context, runTool, toWall, type AgentGrant, type AgentTask, type Ctx, type Via } from "../_shared/agentTools.ts";

export { fromWall, toWall, validZone } from "../_shared/agentTools.ts";

type Op = Parameters<typeof runTool>[1];
type Args = Record<string, unknown>;
type Task = AgentTask & { deletedAt?: string | null };
type Habit = { id: string; name: string; kind: string; value: number; target: number; done: boolean | null };

export const HELP = [
  "add <text> — add a task (same tokens as the app: tomorrow 5pm, 30m, by fri, !high, #tag, ~List)",
  "today · week · overdue · inbox · waiting · trash — list tasks, numbered",
  "list <name> · search <text>",
  "view N — a task's details and its full id",
  "update N <tokens> — change the date, deadline, duration, priority, list or tags, e.g. update 2 fri 5pm !high #work",
  "done N · reopen N · snooze N <when> · move N <list> · deadline N <date>",
  "delete N — move one task to the Trash (delete N with subtasks if it has any) · restore N",
  "habits · habit <name> — today's habits, or check one in",
  "send @friend <text> — send a task to a friend",
  "focus — your focus status",
  "N is a number from your last list, or a task's full id.",
].join("\n");

export const ADD_ONLY_REPLY = "This connection can only add tasks. To use every command, give it full access in Settings → Connections.";

/** send_task's error codes in words; the first four match MESSAGES in src/lib/sync/social.ts (this function can't import it). */
const SEND_ERRORS: Record<string, string> = {
  too_many_sent: "You've sent a lot of tasks today. Try again tomorrow.",
  bad_subtask: "One of the subtasks can't be sent.",
  too_many_subtasks: "That task has too many subtasks to send.",
  bad_due_date: "That due date isn't one Momentum can use.",
  bad_checklist: "That checklist can't be sent.",
};
export function sendError(message: string, handle: string): string {
  if (message.includes("not_friends")) return `@${handle} isn't your friend on Momentum.`;
  const code = Object.keys(SEND_ERRORS).find((k) => message.includes(k));
  return code ? SEND_ERRORS[code] : "Couldn't send that task. Try again in a moment.";
}


const COMMANDS = ["add", "today", "week", "overdue", "inbox", "list", "search", "waiting", "view", "update", "done", "reopen",
  "snooze", "move", "deadline", "delete", "restore", "trash", "habit", "habits", "send", "focus", "help", "start"] as const;
type Command = (typeof COMMANDS)[number];
type Parsed = { cmd: Command; arg: string };

/** Splits "/done 2" or "done 2" into a command and its argument; anything else is `null`. */
export function parseCommand(text: string): Parsed | null {
  const m = /^(\S+)\s*([\s\S]*)$/.exec(text.trim().replace(/^\//, ""));
  if (!m) return null;
  const word = m[1].toLowerCase();
  return (COMMANDS as readonly string[]).includes(word) ? { cmd: word as Command, arg: m[2].trim() } : null;
}

type Item = { id: string };
/** Where a connection's last numbered listing lives, for an hour. */
type Listings = { load(): Promise<Item[] | null>; save(items: Item[]): Promise<void> };
type Env = { c: Ctx; listings: Listings };

/** The webhook's grant: its row's scopes (checked at this boundary, D370; a row from before the scopes column follows its permission). */
const grantOf = (hook: { scopes?: unknown; permission?: unknown; confirm_delete?: unknown }): AgentGrant =>
  ({ id: "webhook", kind: "webhook", name: "Webhook", scopes: core.grantScopes(hook.scopes, hook.permission), confirmDelete: hook.confirm_delete !== false });

/** Writes are labelled with the webhook, one call one batch (D371); approvals are filed as "webhook" (D379). */
const VIA: Via = { source: { kind: "connection", linkId: "webhook", platform: "webhook" }, ask: "webhook" };
/** A command's reply while it waits for the app: the user sends the same command again. */
const sayAsk: Via["say"] = (step, summary) =>
  step === "pending" ? `Approve this in the Momentum app first: ${summary}. Then send the same command again.` : `You declined this in Momentum: ${summary}.`;

const call = async <R>(e: Env, op: Op, args: Args = {}) => (await runTool(e.c, op, args)) as R;
const tasksOf = async (e: Env, op: Op, args: Args) => (await call<{ tasks: Task[] }>(e, op, args)).tasks;

const fresh = (at: unknown) => typeof at === "string" && Date.parse(at) > Date.now() - 3_600_000;

const hookListings = (db: SupabaseClient, account: string): Listings => ({
  async load() {
    const { data } = await db.from("webhooks").select("listing, listing_at").eq("account_id", account).maybeSingle();
    return data && fresh(data.listing_at) ? (data.listing as Item[]) : null;
  },
  async save(items) {
    await db.from("webhooks").update({ listing: items, listing_at: new Date().toISOString() }).eq("account_id", account);
  },
});

/** Numbers the tasks for `done N` and friends, remembering them for an hour. */
async function listing(e: Env, heading: string, all: Task[], empty: string) {
  const shown = all.slice(0, 50);
  await e.listings.save(shown.map((t) => ({ id: t.id })));
  if (!shown.length) return empty;
  return [heading, ...shown.map((t, i) => `${i + 1}. ${t.title}${t.status === "done" && !t.deletedAt ? " (done)" : ""}`)].join("\n");
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The task an argument names: a number from the last listing, or a full task id. */
async function pick(e: Env, arg: string): Promise<{ id: string; rest: string; index: number | null; items: Item[] | null } | string> {
  const m = /^(\S+)\s*([\s\S]*)$/.exec(arg);
  if (m && UUID.test(m[1])) return { id: m[1].toLowerCase(), rest: m[2].trim(), index: null, items: null };
  if (!m || !/^\d+$/.test(m[1])) return "Which one? Use the number from your last list (e.g. done 2) or the task's full id.";
  const items = await e.listings.load();
  const index = Number(m[1]) - 1;
  const item = items?.[index];
  if (!item) return "That number isn't in your last list (lists last an hour). Ask for today, week or inbox again.";
  return { id: item.id, rest: m[2].trim(), index, items };
}

async function add(e: Env, text: string): Promise<string> {
  if (!text) return "What should I add? e.g. add buy milk tomorrow";
  const r = await call<{ task: Task; note?: string }>(e, "add", { text });
  return `Added "${r.task.title}"${r.task.list === "Inbox" ? "" : ` to ${r.task.list}`}.${r.note ? ` ${r.note}` : ""}`;
}

async function show(e: Env, cmd: "today" | "week" | "overdue" | "inbox" | "waiting"): Promise<string> {
  const view = (v: string, limit = 50) => tasksOf(e, "list", { view: v, limit });
  switch (cmd) {
    case "today": return listing(e, "Today", await view("today"), "Nothing due today.");
    case "week": {
      const end = core.addDaysLocal(core.todayLocal(toWall(new Date(), e.c.tz), e.c.settings.dayEndHour), 6);
      const all = [...(await view("today", 200)), ...(await view("upcoming", 200))];
      return listing(e, "Next 7 days", all.filter((t) => t.planned !== null && t.planned <= end), "Nothing in the next 7 days.");
    }
    case "overdue": return listing(e, "Overdue", await view("overdue"), "Nothing overdue.");
    case "inbox": return listing(e, "Inbox", await view("inbox"), "Your Inbox is empty.");
    case "waiting": return listing(e, "Waiting for", await view("waiting"), "Nothing waiting.");
  }
}

const listNames = async (e: Env) => (await call<{ lists: { name: string }[] }>(e, "lists")).lists.map((l) => l.name);

async function inList(e: Env, name: string): Promise<string> {
  if (!name) return "Which list? e.g. list Work";
  const hit = core.bestName(name, await listNames(e));
  if (!hit) return `No list called "${name}".`;
  return listing(e, hit, await tasksOf(e, "list", { view: hit }), `${hit} has no open tasks.`);
}

/** Open matches first, then done ones (so a task done by mistake can be found and reopened). */
async function search(e: Env, q: string): Promise<string> {
  if (!q) return "Search for what? e.g. search invoice";
  const hits = (await tasksOf(e, "search", { text: q, limit: 200 })).sort((a, b) => Number(a.status === "done") - Number(b.status === "done")).slice(0, 20);
  return listing(e, `Matching "${q}"`, hits, `Nothing matches "${q}".`);
}

const minutes = (m: number) => (m >= 60 ? `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ""}` : `${m}m`);

async function view(e: Env, arg: string): Promise<string> {
  const p = await pick(e, arg);
  if (typeof p === "string") return p;
  const { task: t, subtasks } = await call<{ task: Task; subtasks: Task[] }>(e, "get", { id: p.id });
  return [
    t.title,
    `List: ${t.list}`,
    t.status === "done" ? "Done" : "",
    t.planned && t.planned !== "someday" ? `Date: ${t.planned}${t.start ? ` ${t.start}` : ""}` : "",
    t.repeats ? "Repeats" : "",
    t.deadline ? `Deadline: ${t.deadline}` : "",
    t.durationMin ? `Duration: ${minutes(t.durationMin)}` : "",
    t.priority !== "none" ? `Priority: ${t.priority}` : "",
    t.tags.length ? `Tags: ${t.tags.map((n) => `#${n}`).join(" ")}` : "",
    subtasks.length ? `Subtasks: ${subtasks.filter((k) => k.status === "done").length} of ${subtasks.length} done` : "",
    t.notes ? `Notes: ${t.notes.slice(0, 300)}${t.notes.length > 300 ? "…" : ""}` : "",
    `id: ${t.id}`,
  ].filter(Boolean).join("\n");
}

/** A parsed date or time as the update tool's fields. */
const planFields = (s: core.Schedule): Args =>
  s.kind === "day" ? { date: s.date } : s.kind === "someday" ? { date: "someday" }
    : s.kind === "timed" ? { date: core.toLocalDate(new Date(s.start)), time: core.hhmm(new Date(s.start)), durationMin: core.durationMinutes(s) } : {};

async function change(e: Env, cmd: "done" | "reopen" | "snooze" | "move" | "deadline" | "update", arg: string): Promise<string> {
  const p = await pick(e, arg);
  if (typeof p === "string") return p;
  const { id } = p;
  if (cmd === "done") {
    const { task } = await call<{ task: Task }>(e, "complete", { id });
    // The listing's number now means the completed occurrence, so `reopen N` undoes it.
    if (task.id !== id && p.items && p.index !== null) {
      p.items[p.index] = { id: task.id };
      await e.listings.save(p.items);
    }
    return `Done: "${task.title}".`;
  }
  if (cmd === "reopen") return `Reopened "${(await call<{ task: Task }>(e, "reopen", { id })).task.title}".`;
  const lists = await listNames(e);
  const upd = async (a: Args) => (await call<{ task: Task }>(e, "update", { id, ...a })).task;
  if (cmd === "move") {
    const name = p.rest ? core.bestName(p.rest, lists) : null;
    if (!p.rest || !name) return p.rest ? `No list called "${p.rest}".` : "Move it where? e.g. move 2 Work";
    return `Moved "${(await upd({ list: name })).title}" to ${name}.`;
  }
  const w = core.parseQuickAdd(p.rest, toWall(new Date(), e.c.tz), true, lists);
  if (cmd === "update") {
    const a: Args = {};
    const changes: string[] = [];
    if (w.schedule.kind !== "none") (Object.assign(a, planFields(w.schedule)), changes.push("date"));
    if (w.deadline) (a.deadline = w.deadline, changes.push("deadline"));
    if (w.durationMin) (a.durationMin = w.durationMin, changes.push("duration"));
    if (w.priority !== null) (a.priority = w.priority, changes.push("priority"));
    if (w.listName) {
      const name = core.bestName(w.listName, lists);
      if (!name) return `No list called "${w.listName}".`;
      (a.list = name, changes.push("list"));
    }
    if (w.tags.length) {
      const have = (await call<{ task: Task }>(e, "get", { id })).task.tags;
      (a.tags = [...new Set([...have, ...w.tags])], changes.push("tags"));
    }
    if (!changes.length) return "Nothing to change in that. Use the app's tokens, e.g. update 2 fri 5pm 30m by dec 24 !high #work ~Home";
    return `Updated "${(await upd(a)).title}": ${changes.join(", ")}.`;
  }
  if (w.schedule.kind === "none") return cmd === "snooze" ? "Snooze to when? e.g. snooze 2 tomorrow 9am" : "Which date? e.g. deadline 2 friday";
  if (cmd === "deadline") {
    const s = w.schedule;
    const date = s.kind === "day" ? s.date : s.kind === "timed" ? core.toLocalDate(new Date(s.start)) : null;
    if (!date) return "Which date? e.g. deadline 2 friday";
    return `Deadline for "${(await upd({ deadline: date })).title}": ${date}.`;
  }
  return `Snoozed "${(await upd(planFields(w.schedule))).title}".`;
}

/** Moves one task (and, only when asked, its subtasks) to the Trash (D287). Never more than one. */
async function remove(e: Env, arg: string): Promise<string> {
  const m = /^(\S+)(\s+with\s+subtasks|\s+series)?$/i.exec(arg.trim());
  if (!m) return "Delete one task at a time: delete N (a number from your last list or the task's full id), delete N with subtasks, or delete N series.";
  const p = await pick(e, m[1]);
  if (typeof p === "string") return p;
  const { task: t } = await call<{ task: Task }>(e, "get", { id: p.id });
  const withSubtasks = /subtasks/i.test(m[2] ?? "");
  // A repeating task is listed as its current occurrence: only that one goes unless asked for the series.
  const one = !!t.repeats && !/series/i.test(m[2] ?? "");
  // Said before asking: the user shouldn't approve a delete that then doesn't happen.
  if (!one && t.subtasks && !withSubtasks) return `"${t.title}" has ${t.subtasks} subtask${t.subtasks === 1 ? "" : "s"}. To move them to the Trash too, send: delete ${m[1]} with subtasks`;
  const r = await call<{ deleted: Task; subtasks: Task[] }>(e, "delete", { id: t.id, withSubtasks, scope: t.repeats && !one ? "all" : "this" });
  if (one) return `Removed that occurrence of "${t.title}"; earlier ones stay. To move the whole series to the Trash, send: delete ${m[1]} series`;
  const kids = r.subtasks;
  const also = kids.length ? ` with ${kids.length} subtask${kids.length === 1 ? "" : "s"} (${kids.map((k) => `"${k.title}"`).join(", ")})` : "";
  return `Moved "${t.title}"${also} to the Trash. To undo: restore ${t.id}`;
}

const trashed = (e: Env) => tasksOf(e, "trash", { limit: 200 });

/** Brings a trashed task back, with its trashed parents and the subtasks deleted with it. */
async function restore(e: Env, arg: string): Promise<string> {
  const p = await pick(e, arg.trim());
  if (typeof p === "string") return p;
  if (p.rest) return "Restore one task at a time: restore N.";
  const all = await trashed(e);
  const t = all.find((x) => x.id === p.id);
  if (!t) return "That task isn't in the Trash any more.";
  const parents: Task[] = [];
  for (let up = all.find((x) => x.id === t.parentId); up && parents.length < 10; up = all.find((x) => x.id === up!.parentId)) parents.push(up);
  for (const x of [t, ...parents]) await call(e, "restore", { id: x.id });
  return `Restored "${t.title}"${parents.length ? ` and its parent "${parents[0].title}"` : ""}.`;
}

async function habit(e: Env, name: string): Promise<string> {
  if (!name) return "Which habit? e.g. habit read";
  const { habits } = await call<{ habits: Habit[] }>(e, "habits");
  const hit = core.bestName(name, habits.map((h) => h.name));
  const h = habits.find((x) => x.name === hit);
  if (!h) return `No habit called "${name}".`;
  if (h.kind === "once" && h.done) return `"${h.name}" is already checked in today.`;
  await call(e, "checkin", { habit: h.id });
  return `Checked in "${h.name}".`;
}

async function habitList(e: Env): Promise<string> {
  const { habits } = await call<{ habits: Habit[] }>(e, "habits");
  if (!habits.length) return "You have no habits yet.";
  const lines = habits.map((h) => {
    const state = h.kind === "count" || h.kind === "amount" ? `${h.value} of ${h.target}`
      : h.kind === "limit" ? `${h.value} (max ${h.target})`
      : h.kind === "quit" ? (h.value ? "slipped today" : "clear today")
      : h.done ? "done" : "not yet";
    return `${h.name}: ${state}`;
  });
  return ["Habits today", ...lines].join("\n");
}

async function focus(e: Env): Promise<string> {
  const f = await call<{ status: string; endsAt?: string }>(e, "focus");
  return f.status === "running" && f.endsAt ? `Focusing until ${core.hhmm(toWall(new Date(f.endsAt), e.c.tz))}.` : "You're not focusing right now.";
}

async function sendTo(e: Env, arg: string): Promise<string> {
  const m = /^@?([a-z0-9_]{3,20})\s+([\s\S]+)$/i.exec(arg);
  if (!m) return "Send to whom? e.g. send @sam review the draft friday";
  const { db, account, tz } = e.c;
  const { data: friend } = await db.from("profiles").select("id, handle").eq("handle", m[1].toLowerCase()).maybeSingle();
  const p = core.parseQuickAdd(m[2], toWall(new Date(), tz));
  if (!friend) return `@${m[1]} isn't your friend on Momentum.`;
  const { error } = await db.rpc("send_task", {
    p_sender: account, p_recipient: friend.id,
    p_payload: { title: p.title, priority: p.priority ?? 0, due_date: p.schedule.kind === "day" ? p.schedule.date : null },
  });
  if (error) return sendError(error.message, m[1]);
  return `Sent "${p.title}" to @${friend.handle}. You'll see when they accept it.`;
}

/** Runs one webhook command within the connection's scopes, read on every command (D370). */
async function run(e: Env, { cmd, arg }: Parsed): Promise<string> {
  try {
    switch (cmd) {
      case "add": return await add(e, arg);
      case "today": case "week": case "overdue": case "inbox": case "waiting": return await show(e, cmd);
      case "list": return await inList(e, arg);
      case "search": return await search(e, arg);
      case "view": return await view(e, arg);
      case "done": case "reopen": case "snooze": case "move": case "deadline": case "update": return await change(e, cmd, arg);
      case "delete": return await remove(e, arg);
      case "restore": return await restore(e, arg);
      case "trash": return await listing(e, "Trash", await trashed(e), "The Trash is empty.");
      case "habit": return await habit(e, arg);
      case "habits": return await habitList(e);
      case "send": return await sendTo(e, arg);
      case "focus": return await focus(e);
      case "help": case "start": return e.c.grant.scopes.includes("read") ? HELP : `${ADD_ONLY_REPLY}\n\n${HELP.split("\n")[0]}`;
    }
  } catch (err) {
    if (!(err instanceof AgentError)) throw err;
    return err.message.startsWith("No task with id") ? "That task is gone." : err.message;
  }
}

/**
 * The personal webhook, 500 calls a day per account. `{"tool": "add_task", "args": {…}}` runs an agent tool and returns its result
 * (`{"tool": "tools"}` lists the ones the webhook may use); `{"text": "…"}` adds a task; `{"command": "…"}` runs any command the
 * webhook's access allows (add-only by default).
 */
export const TOO_BIG = Symbol("too big");
export async function runWebhook(db: SupabaseClient, secret: string, readJson: () => Promise<unknown>, ip = "unknown"): Promise<{ status: number; body: Record<string, unknown> }> {
  // Per address, before the secret is looked up, so wrong keys are counted too.
  const { data: seen } = await db.rpc("hit_rate", { p_key: `hook:ip:${ip}`, p_max: 600, p_window: "1 hour" });
  if (!seen) return { status: 429, body: { error: "too many requests" } };
  const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret))), (b) => b.toString(16).padStart(2, "0")).join("");
  const { data: hook } = await db.from("webhooks").select("account_id, permission, scopes, confirm_delete").eq("secret_hash", hash).maybeSingle();
  if (!hook) return { status: 404, body: { error: "unknown webhook" } };
  const { data: ok } = await db.rpc("hit_rate", { p_key: `hook:${hook.account_id}`, p_max: 500, p_window: "1 day" });
  if (!ok) return { status: 429, body: { error: "500 a day" } };
  const body = await readJson();
  if (body === TOO_BIG) return { status: 413, body: { error: "too large" } };
  const b = (typeof body === "object" && body !== null ? body : {}) as { text?: unknown; command?: unknown; tool?: unknown; args?: unknown };
  const grant = grantOf(hook);
  const account = hook.account_id as string;
  if (b.tool !== undefined) {
    if (b.tool === "tools") return { status: 200, body: { ok: true, result: core.toolsFor(grant.scopes) } };
    const op = typeof b.tool === "string" && Object.hasOwn(core.TOOL_OP, b.tool) ? core.TOOL_OP[b.tool] : null;
    if (!op) return { status: 400, body: { error: `unknown tool; send {"tool": "tools"} to list them` } };
    const d = core.decide(grant, { op });
    if (d.kind === "deny") return { status: 403, body: { error: core.denyMessage(d.missing) } };
    try {
      return { status: 200, body: { ok: true, result: await runTool(await context(db, account, grant, VIA), op, b.args) } };
    } catch (e) {
      if (e instanceof AgentError) return { status: 400, body: { error: e.message } };
      throw e;
    }
  }
  const input = b.command !== undefined ? b.command : b.text;
  if (typeof input !== "string" || !input.trim() || input.length > 2000) return { status: 400, body: { error: 'send {"text": "…"}, {"command": "…"} or {"tool": "…", "args": {…}}' } };
  const parsed: Parsed = b.command !== undefined ? parseCommand(input) ?? { cmd: "help", arg: "" } : { cmd: "add", arg: input.trim() };
  const missing = core.missingScope(grant.scopes, core.CHAT_COMMAND_SCOPE[parsed.cmd]);
  if (missing) return { status: 403, body: { error: core.denyMessage(missing) } };
  const c = await context(db, account, grant, { ...VIA, say: sayAsk });
  return { status: 200, body: { ok: true, reply: await run({ c, listings: hookListings(db, account) }, parsed) } };
}
