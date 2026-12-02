/*
 * The one inbound function (ADR 0008). Each adapter verifies its caller, turns the request into
 * text for bot.ts, and turns the reply into that platform's private reply. Every source answers
 * within 3 seconds; slower work is acknowledged and followed up.
 *
 *   POST /telegram       Telegram bot webhook (secret token header), private chats only
 *   POST /webhook        the personal webhook, its secret in `X-Webhook-Secret` (SOC-21): `{ "text": "…" }` adds, `{ "command": "…" }` runs a command (D288)
 *   POST /send           a sent task from a signed-in friend (their access token)
 *   POST /digest         pg_cron's Digest run (shared secret)
 */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { digestText, runChat, runWebhook, TOO_BIG, type Chat, type Link } from "./bot.ts";

export type Env = Partial<Record<
  | "SUPABASE_URL" | "SUPABASE_SERVICE_ROLE_KEY" | "TELEGRAM_BOT_TOKEN" | "TELEGRAM_SECRET" | "DIGEST_SECRET",
  string>>;
export type Opts = { fetch?: typeof fetch; waitUntil?: (p: Promise<unknown>) => void; deadlineMs?: number; now?: () => number };

const enc = new TextEncoder();
const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
const deny = (msg = "bad signature") => json({ error: msg }, 401);

/** Compares secrets without leaking where they differ. */
export function same(a: string, b: string): boolean {
  if (!a || !b) return false;
  const x = enc.encode(a), y = enc.encode(b);
  let d = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) d |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return d === 0;
}

/**
 * How long a command may run before the "thinking…" placeholder goes out. Telegram gives up
 * after 3 s, counted from its request, and a cold start of this function already took ~2.3 s on the
 * live project before any code ran: the wait plus a cold start must stay under 3 s.
 */
export const REPLY_DEADLINE_MS = 500;

const MAX_BODY = 16 * 1024;
/** The request body as text, or null when it is over 16 KB (checked on content-length, then while reading). */
async function readBody(req: Request): Promise<string | null> {
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BODY) return null;
  const rd = req.body?.getReader();
  if (!rd) return "";
  const dec = new TextDecoder();
  let s = "", n = 0;
  for (;;) {
    const { done, value } = await rd.read();
    if (done) break;
    n += value.length;
    if (n > MAX_BODY) { await rd.cancel(); return null; }
    s += dec.decode(value, { stream: true });
  }
  return s + dec.decode();
}
const tooBig = () => json({ error: "too large" }, 413);
/** True the first time a platform event id is seen (an hour's memory); replays and retries are skipped. */
const firstSeen = async (db: SupabaseClient, key: string) => !!(await db.rpc("first_seen", { p_key: key })).data;

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/**
 * Runs `work` and answers with its result if it finishes in time; otherwise answers with
 * `early()` at once and hands the result to `later` (sent after the response).
 */
async function inTime(work: Promise<string>, opts: Opts, early: () => Response, now: (text: string) => Response, later: (text: string) => Promise<unknown>) {
  const timer = new Promise<null>((r) => setTimeout(() => r(null), opts.deadlineMs ?? REPLY_DEADLINE_MS));
  const safe = work.catch((e) => { console.error(e); return "Something went wrong. Try again in a moment."; });
  const first = await Promise.race([safe, timer]);
  if (first !== null) return now(first);
  const follow = safe.then(later).catch((e) => console.error("follow-up failed", e instanceof Error ? e.name : "error"));
  opts.waitUntil?.(follow);
  return early();
}

// ---------- adapters ----------

async function telegram(req: Request, env: Env, db: SupabaseClient, opts: Opts, f: typeof fetch): Promise<Response> {
  if (!same(req.headers.get("x-telegram-bot-api-secret-token") ?? "", env.TELEGRAM_SECRET ?? "")) return deny();
  const raw = await readBody(req);
  if (raw === null) return tooBig();
  let u;
  try { u = JSON.parse(raw); } catch { return json({ error: "bad request" }, 400); }
  if (u === null || typeof u !== "object") return json({ error: "bad request" }, 400);
  if (u.update_id !== undefined && !(await firstSeen(db, `telegram:${u.update_id}`))) return json({});
  const m = u.message;
  // Private chats only: replies stay private, and group messages are never read (ADR 0008).
  if (!m?.text || m.chat?.type !== "private") return json({});
  const chat: Chat = { source: "telegram", externalId: String(m.from.id), label: m.from.username ?? null, reply: { chat_id: m.chat.id } };
  const send = (text: string) => ({ method: "sendMessage", chat_id: m.chat.id, text: clip(text, 4000) });
  return inTime(runChat(db, chat, m.text, true), opts, () => json({}), (text) => json(send(text)), (text) =>
    f(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(send(text)),
    }));
}

const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, content-type, apikey, x-client-info, x-webhook-secret", "access-control-allow-methods": "POST, OPTIONS" };

/** A sent task (D260): the signed-in sender, checked friendship, then the recipient's Requests. */
async function sendTask(req: Request, db: SupabaseClient): Promise<Response> {
  const token = /^Bearer (.+)$/.exec(req.headers.get("authorization") ?? "")?.[1];
  const { data: who } = token ? await db.auth.getUser(token) : { data: { user: null } };
  if (!who.user) return json({ error: "sign in" }, 401, CORS);
  const raw = await readBody(req);
  if (raw === null) return tooBig();
  const body = (() => { try { return JSON.parse(raw); } catch { return null; } })();
  if (typeof body?.to !== "string" || typeof body?.task?.title !== "string") return json({ error: "send {to, task: {title, …}}" }, 400, CORS);
  const { data, error } = await db.rpc("send_task", { p_sender: who.user.id, p_recipient: body.to, p_payload: body.task });
  if (error) {
    console.error("send_task failed", error.message);
    return json({ error: "Couldn't send that task." }, error.message.includes("not_friends") ? 403 : 400, CORS);
  }
  return json({ id: data }, 200, CORS);
}

/** Sends every due Digest to its chat and marks it sent for the account's day. */
async function digest(req: Request, env: Env, db: SupabaseClient, f: typeof fetch): Promise<Response> {
  if (!same(req.headers.get("x-digest-secret") ?? "", env.DIGEST_SECRET ?? "")) return deny();
  const { data: due, error } = await db.rpc("due_digests");
  if (error) throw error;
  let sent = 0;
  for (const d of due as { id: string; account_id: string; source: Link["source"]; reply: Record<string, string>; today: string }[]) {
    try {
      const text = await digestText(db, { id: d.id, account_id: d.account_id, source: d.source, external_id: "" });
      await deliver(env, f, d.source, d.reply, text);
      await db.from("chat_links").update({ digest_sent: d.today }).eq("id", d.id);
      sent++;
    } catch (e) {
      console.error("digest failed", d.id, e instanceof Error && /^telegram /.test(e.message) ? e.message : "error");
      // A chat that can never receive it (blocked bot) skips today instead of being retried every tick;
      // it tries again tomorrow, so a user who unblocks the bot gets their digest back. Transient errors stay due.
      if (e instanceof Permanent) await db.from("chat_links").update({ digest_sent: d.today }).eq("id", d.id);
    }
  }
  return json({ sent });
}

/** A delivery that will never work for this chat, as opposed to one worth retrying. */
class Permanent extends Error {}

/** A message to a linked chat outside a reply: the Telegram chat. */
async function deliver(env: Env, f: typeof fetch, source: Link["source"], reply: Record<string, string>, text: string) {
  const r = await f(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ chat_id: reply.chat_id, text: clip(text, 4000) }),
  });
  if (r.ok) return;
  // Telegram: 403 blocked, 400 chat not found. 429 and 5xx are transient.
  throw [400, 403, 404].includes(r.status) ? new Permanent(`${source} ${r.status}`) : new Error(`${source} ${r.status}`);
}

export async function handle(req: Request, env: Env, opts: Opts = {}): Promise<Response> {
  const f = opts.fetch ?? fetch;
  const path = new URL(req.url).pathname.replace(/^.*?\/inbound/, "");
  const db = createClient(env.SUPABASE_URL ?? "", env.SUPABASE_SERVICE_ROLE_KEY ?? "", { auth: { persistSession: false, autoRefreshToken: false } });
  try {
    if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
    if (req.method !== "POST") return json({ error: "not found" }, 404);
    if (path === "/telegram") return await telegram(req, env, db, opts, f);
    if (path === "/send") return await sendTask(req, db);
    if (path === "/digest") return await digest(req, env, db, f);
    // The secret travels in a header, out of request logs (SOC-21). The `/webhook/<key>` path form still works so copied URLs keep working.
    // ponytail: the path form puts the secret in URLs and logs; drop it once users have re-copied header URLs.
    const key = path === "/webhook" ? req.headers.get("x-webhook-secret")?.trim() ?? "" : /^\/webhook\/([0-9a-f]{48})$/.exec(path)?.[1];
    if (key !== undefined) {
      if (!/^[0-9a-f]{48}$/.test(key)) return json({ error: "not found" }, 404);
      const ip = (req.headers.get("cf-connecting-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0] ?? "unknown").trim().slice(0, 64);
      // The key is checked inside runWebhook before the body is read at all.
      const r = await runWebhook(db, key, async () => {
        const raw = await readBody(req);
        if (raw === null) return TOO_BIG;
        try { return JSON.parse(raw); } catch { return null; }
      }, ip);
      return json(r.body, r.status);
    }
    return json({ error: "not found" }, 404);
  } catch (e) {
    console.error(path.replace(/[0-9a-f]{48}/g, "<key>"), e instanceof Error ? e.message.replace(/[0-9a-f]{48}/g, "<key>") : "error");
    return json({ error: "server error" }, 500);
  }
}
