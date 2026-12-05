/*
 * The one inbound function (ADR 0008): the personal webhook and sent tasks.
 *
 *   POST /webhook        the personal webhook, its secret in `X-Webhook-Secret` (SOC-21): `{ "text": "…" }` adds, `{ "command": "…" }` runs a command (D288)
 *   POST /send           a sent task from a signed-in friend (their access token)
 */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { runWebhook, TOO_BIG } from "./bot.ts";

export type Env = Partial<Record<"SUPABASE_URL" | "SUPABASE_SERVICE_ROLE_KEY", string>>;

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });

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
const tooBig = (headers: Record<string, string> = {}) => json({ error: "too large" }, 413, headers);
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, content-type, apikey, x-client-info, x-webhook-secret", "access-control-allow-methods": "POST, OPTIONS" };

/** A sent task (D260): the signed-in sender, checked friendship, then the recipient's Requests. */
async function sendTask(req: Request, db: SupabaseClient): Promise<Response> {
  const token = /^Bearer (.+)$/.exec(req.headers.get("authorization") ?? "")?.[1];
  const { data: who } = token ? await db.auth.getUser(token) : { data: { user: null } };
  if (!who.user) return json({ error: "sign in" }, 401, CORS);
  const raw = await readBody(req);
  if (raw === null) return tooBig(CORS);
  const body = (() => { try { return JSON.parse(raw); } catch { return null; } })();
  if (typeof body?.to !== "string" || typeof body?.task?.title !== "string") return json({ error: "send {to, task: {title, …}}" }, 400, CORS);
  const { data, error } = await db.rpc("send_task", { p_sender: who.user.id, p_recipient: body.to, p_payload: body.task });
  if (error) {
    console.error("send_task failed", error.message);
    return json({ error: "Couldn't send that task." }, error.message.includes("not_friends") ? 403 : 400, CORS);
  }
  return json({ id: data }, 200, CORS);
}

export async function handle(req: Request, env: Env): Promise<Response> {
  const path = new URL(req.url).pathname.replace(/^.*?\/inbound/, "");
  const db = createClient(env.SUPABASE_URL ?? "", env.SUPABASE_SERVICE_ROLE_KEY ?? "", { auth: { persistSession: false, autoRefreshToken: false } });
  try {
    if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
    if (req.method !== "POST") return json({ error: "not found" }, 404);
    if (path === "/send") return await sendTask(req, db);
    // The secret travels in a header, out of request logs (SOC-21). The `/webhook/<key>` path form still works so copied URLs keep working.
    // ponytail: the path form puts the secret in URLs and logs; drop it once users have re-copied header URLs.
    const key = path === "/webhook" ? req.headers.get("x-webhook-secret")?.trim() ?? "" : /^\/webhook\/([0-9a-f]{48})$/.exec(path)?.[1];
    if (key !== undefined) {
      if (!/^[0-9a-f]{48}$/.test(key)) return json({ error: "not found" }, 404);
      const ip = (req.headers.get("cf-connecting-ip") ?? req.headers.get("x-forwarded-for")?.split(",").at(-1) ?? "unknown").trim().slice(0, 64);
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
