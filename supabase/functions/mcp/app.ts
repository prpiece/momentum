/*
 * The hosted MCP server (ADR 0009, PLAN D372): stateless MCP Streamable HTTP and the OAuth 2.1 authorization
 * server for it, in one function. Paths below the function's URL (`…/functions/v1/mcp`, the resource):
 *
 *   POST /                                      MCP JSON-RPC: initialize, ping, tools/list, tools/call (GET: 405)
 *   GET  /.well-known/oauth-protected-resource  protected-resource metadata (RFC 9728)
 *   GET  /.well-known/oauth-authorization-server authorization-server metadata (RFC 8414)
 *   POST /register                              dynamic client registration (RFC 7591), public clients only
 *   GET  /authorize                             the approval page (approve.ts, D380)
 *   POST /authorize/csrf                        a one-time CSRF value for the signed-in user (the page's form)
 *   POST /authorize                             the signed-in user approves (or denies): grant + 60 s code
 *   POST /token                                 authorization_code (PKCE S256) and refresh_token (rotating)
 *   POST /revoke                                revokes the token's grant (RFC 7009)
 *
 * Tokens are opaque and stored only as SHA-256 hashes. Scopes live on the grant row, read on every call, so a
 * narrowed or revoked grant applies at once. Cookies are never read; browsers must come from an allowed origin.
 * Logs hold grant ids, tools and outcomes only, never task text.
 */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import * as core from "./core.bundle.js";
import type { AgentGrant, AgentScope } from "./core.bundle.js";
import { approvalPage } from "./approve.ts";
import { context, runTool } from "../_shared/agentTools.ts";

export type Env = Partial<Record<"SUPABASE_URL" | "SUPABASE_SERVICE_ROLE_KEY" | "SUPABASE_ANON_KEY" | "MCP_PUBLIC_URL", string>>;
export type Opts = { now?: () => number };

/** Browser origins of known agent clients (spec default). The function's own origin is allowed too (the approval page). */
export const ALLOWED_ORIGINS = ["https://claude.ai", "https://chatgpt.com", "https://cursor.com"];
export const ACCESS_TTL_S = 3600;
export const REFRESH_TTL_S = 30 * 86_400;
export const CODE_TTL_S = 60;
export const MAX_AGENTS = 5;
export const CALLS_PER_MINUTE = 120;
export const WRITES_PER_DAY = 1000;
const SCOPES: readonly AgentScope[] = ["read", "add", "write", "calendar", "delete"];
const PROTOCOLS = ["2024-11-05", "2025-03-26", "2025-06-18"];
const WRITE_OPS: ReadonlySet<string> = new Set(["add", "update", "complete", "reopen", "delete", "restore", "checkin"]);

const enc = new TextEncoder();
const b64url = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const secret = () => b64url(crypto.getRandomValues(new Uint8Array(32)));
const sha256 = async (s: string) => new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(s)));
const hashOf = async (s: string) => [...(await sha256(s))].map((x) => x.toString(16).padStart(2, "0")).join("");
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const at = (now: number, s: number) => new Date(now + s * 1000).toISOString();

type Base = { resource: string; origin: string; cors: Record<string, string> };

const json = (b: Base, body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store", ...b.cors, ...headers } });
const oauthError = (b: Base, error: string, description: string, status = 400) => json(b, { error, error_description: description }, status);
const MAX_BODY = 64 * 1024;
/** Streams the request body up to MAX_BODY bytes, or null when over the limit. */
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
const tooBig = (b: Base) => json(b, { error: "payload_too_large" }, 413);
const parseJson = (raw: string): unknown => { try { return JSON.parse(raw); } catch { return null; } };

/** 401 with where to start signing in (MCP authorization, RFC 9728 §5.1). */
const unauthorized = (b: Base, bad: boolean) =>
  json(b, { error: bad ? "invalid_token" : "unauthorized", error_description: "Sign in to Momentum to connect this agent." }, 401, {
    "www-authenticate": `Bearer resource_metadata="${b.resource}/.well-known/oauth-protected-resource"${bad ? ', error="invalid_token"' : ""}`,
  });

/** Seconds until the fixed window a `hit_rate` count is in ends. */
const retryAfter = (now: number, windowS: number) => String(windowS - (Math.floor(now / 1000) % windowS));

async function hit(db: SupabaseClient, key: string, max: number, window: string): Promise<boolean> {
  const { data, error } = await db.rpc("hit_rate", { p_key: key, p_max: max, p_window: window });
  if (error) throw error;
  return data === true;
}

/** A redirect URI a client may register: https, or http on a loopback address; no fragment. */
export function redirectOk(u: unknown): u is string {
  if (typeof u !== "string" || u.length > 2000) return false;
  try {
    const url = new URL(u);
    if (url.hash || url.username || url.password) return false;
    return url.protocol === "https:" || (url.protocol === "http:" && ["127.0.0.1", "[::1]", "localhost"].includes(url.hostname));
  } catch {
    return false;
  }
}

// The platform proxy appends the caller's address last; earlier X-Forwarded-For entries are client-supplied.
const ipOf = (req: Request) => (req.headers.get("cf-connecting-ip") ?? req.headers.get("x-forwarded-for")?.split(",").at(-1) ?? "shared").trim().slice(0, 64);

// ---------- metadata ----------

const resourceMetadata = (b: Base) => ({ resource: b.resource, authorization_servers: [b.resource], scopes_supported: SCOPES, bearer_methods_supported: ["header"], resource_name: "Momentum" });

const serverMetadata = (b: Base) => ({
  issuer: b.resource,
  authorization_endpoint: `${b.resource}/authorize`,
  token_endpoint: `${b.resource}/token`,
  registration_endpoint: `${b.resource}/register`,
  revocation_endpoint: `${b.resource}/revoke`,
  response_types_supported: ["code"],
  grant_types_supported: ["authorization_code", "refresh_token"],
  code_challenge_methods_supported: ["S256"],
  token_endpoint_auth_methods_supported: ["none"],
  revocation_endpoint_auth_methods_supported: ["none"],
  scopes_supported: SCOPES,
});

// ---------- registration ----------

async function register(req: Request, b: Base, db: SupabaseClient, now: number): Promise<Response> {
  if (!(await hit(db, `mcp:reg:${ipOf(req)}`, 10, "1 hour"))) return json(b, { error: "slow_down" }, 429, { "retry-after": retryAfter(now, 3600) });
  if (!(await hit(db, "mcp:reg:all", 300, "1 hour"))) return json(b, { error: "slow_down" }, 429, { "retry-after": retryAfter(now, 3600) });
  const raw = await readBody(req);
  if (raw === null) return tooBig(b);
  const body = parseJson(raw) as Record<string, unknown> | null;
  if (typeof body !== "object" || body === null) return oauthError(b, "invalid_client_metadata", "Send the client metadata as JSON.");
  const uris = body.redirect_uris;
  if (!Array.isArray(uris) || uris.length < 1 || uris.length > 5 || !uris.every(redirectOk)) {
    return oauthError(b, "invalid_redirect_uri", "redirect_uris: 1 to 5 https addresses, or http on 127.0.0.1, [::1] or localhost.");
  }
  if (body.token_endpoint_auth_method !== undefined && body.token_endpoint_auth_method !== "none") return oauthError(b, "invalid_client_metadata", "Only public clients (token_endpoint_auth_method none) are supported.");
  const name = typeof body.client_name === "string" && body.client_name.trim() ? body.client_name.replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, 100) : new URL(uris[0]).host;
  await db.rpc("agent_clients_expire");
  // Every client still unused counts: a flood of registrations stops here.
  const { count } = await db.from("agent_clients").select("id", { count: "exact", head: true }).is("used_at", null);
  if ((count ?? 0) >= 2000) return json(b, { error: "temporarily_unavailable" }, 503, { "retry-after": "3600" });
  const { data, error } = await db.from("agent_clients").insert({ name, redirect_uris: uris }).select("id, created_at").single();
  if (error) throw error;
  return json(b, {
    client_id: data.id, client_name: name, redirect_uris: uris, grant_types: ["authorization_code", "refresh_token"], response_types: ["code"],
    token_endpoint_auth_method: "none", client_id_issued_at: Math.floor(Date.parse(data.created_at) / 1000),
  }, 201);
}

// ---------- authorization (the approval page's endpoints) ----------

/** The signed-in user from their Supabase access token. */
async function signedIn(req: Request, db: SupabaseClient): Promise<string | null> {
  const token = /^Bearer (\S+)$/.exec(req.headers.get("authorization") ?? "")?.[1];
  if (!token) return null;
  const { data } = await db.auth.getUser(token);
  return data.user?.id ?? null;
}

async function csrf(req: Request, b: Base, db: SupabaseClient, now: number): Promise<Response> {
  const account = await signedIn(req, db);
  if (!account) return oauthError(b, "login_required", "Sign in first.", 401);
  if (!(await hit(db, `mcp:csrf:${account}`, 30, "1 hour"))) return json(b, { error: "slow_down" }, 429, { "retry-after": retryAfter(now, 3600) });
  await db.from("agent_csrf").delete().eq("account_id", account).lt("expires_at", new Date(now).toISOString());
  const value = secret();
  const { error } = await db.from("agent_csrf").insert({ hash: await hashOf(value), account_id: account, expires_at: at(now, 600) });
  if (error) throw error;
  return json(b, { csrf: value });
}

/**
 * The user's answer on the approval page: `{ client_id, redirect_uri, code_challenge, code_challenge_method, resource,
 * scope?, state?, name?, csrf, deny? }` with their Supabase access token. Answers `{ redirect }`, where the page sends
 * the browser: back to the agent with a code, or with `error=access_denied`.
 */
async function authorize(req: Request, b: Base, db: SupabaseClient, now: number): Promise<Response> {
  const account = await signedIn(req, db);
  if (!account) return oauthError(b, "login_required", "Sign in first.", 401);
  if (!(await hit(db, `mcp:auth:${account}`, 30, "1 hour"))) return json(b, { error: "slow_down" }, 429, { "retry-after": retryAfter(now, 3600) });
  const raw = await readBody(req);
  if (raw === null) return tooBig(b);
  const p = parseJson(raw) as Record<string, unknown> | null;
  if (typeof p !== "object" || p === null) return oauthError(b, "invalid_request", "Send the request as JSON.");
  const { data: token } = await db.from("agent_csrf").delete().eq("hash", await hashOf(String(p.csrf ?? ""))).eq("account_id", account).select("expires_at").maybeSingle();
  if (!token || Date.parse(token.expires_at) <= now) return oauthError(b, "invalid_request", "This approval form expired. Start again from the agent.", 403);
  if (typeof p.client_id !== "string" || !UUID.test(p.client_id)) return oauthError(b, "invalid_client", "Unknown client.");
  const { data: client } = await db.from("agent_clients").select("id, name, redirect_uris").eq("id", p.client_id).maybeSingle();
  if (!client) return oauthError(b, "invalid_client", "Unknown client.");
  // Never redirect to an address the client didn't register: the code would go to whoever owns it.
  if (typeof p.redirect_uri !== "string" || !(client.redirect_uris as string[]).includes(p.redirect_uri)) return oauthError(b, "invalid_request", "redirect_uri isn't one this client registered.");
  const redirectUri = p.redirect_uri;
  const back = (params: Record<string, string>) => {
    const u = new URL(redirectUri);
    for (const [k, v] of Object.entries({ ...params, ...(typeof p.state === "string" ? { state: p.state } : {}) })) u.searchParams.set(k, v);
    return u.toString();
  };
  if (p.deny === true) return json(b, { redirect: back({ error: "access_denied" }) });
  if (p.code_challenge_method !== "S256") return oauthError(b, "invalid_request", "code_challenge_method must be S256.");
  if (typeof p.code_challenge !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(p.code_challenge)) return oauthError(b, "invalid_request", "code_challenge must be an S256 challenge.");
  if (p.resource !== b.resource) return oauthError(b, "invalid_target", `resource must be ${b.resource}.`);
  const asked = typeof p.scope === "string" && p.scope.trim() ? p.scope.trim().split(/\s+/) : ["read"];
  if (!asked.every((x: string) => (SCOPES as readonly string[]).includes(x))) return oauthError(b, "invalid_scope", `Scopes: ${SCOPES.join(", ")}.`);
  const scopes = core.normaliseScopes(asked);
  const name = typeof p.name === "string" && p.name.trim() ? p.name.replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, 100) : client.name;
  const { count } = await db.from("agent_grants").select("id", { count: "exact", head: true }).eq("account_id", account).neq("client_id", client.id);
  if ((count ?? 0) >= MAX_AGENTS) return oauthError(b, "access_denied", `An account can connect up to ${MAX_AGENTS} agents. Remove one in Settings → Connections first.`, 403);
  // Approving the same client again replaces its grant: new scopes, and its old tokens stop working.
  const { data: grant, error } = await db.from("agent_grants")
    .upsert({ account_id: account, client_id: client.id, name, scopes, confirm_delete: true }, { onConflict: "account_id,client_id" }).select("id").single();
  if (error) throw error;
  await db.from("agent_tokens").delete().eq("grant_id", grant.id);
  await db.from("agent_clients").update({ used_at: new Date(now).toISOString() }).eq("id", client.id);
  const code = secret();
  const saved = await db.from("agent_codes").insert({ hash: await hashOf(code), grant_id: grant.id, redirect_uri: p.redirect_uri, challenge: p.code_challenge, resource: b.resource, expires_at: at(now, CODE_TTL_S) });
  if (saved.error) throw saved.error;
  console.info(JSON.stringify({ mcp: "authorize", grant: grant.id, scopes }));
  return json(b, { redirect: back({ code }), code });
}

// ---------- tokens ----------

type GrantRow = { id: string; client_id: string; account_id: string; name: string; scopes: unknown; confirm_delete: boolean };

async function issue(b: Base, db: SupabaseClient, grant: GrantRow, resource: string, now: number): Promise<Response> {
  const access = secret(), refresh = secret();
  const { error } = await db.from("agent_tokens").insert([
    { hash: await hashOf(access), grant_id: grant.id, kind: "access", resource, expires_at: at(now, ACCESS_TTL_S) },
    { hash: await hashOf(refresh), grant_id: grant.id, kind: "refresh", resource, expires_at: at(now, REFRESH_TTL_S) },
  ]);
  if (error) throw error;
  return json(b, { access_token: access, token_type: "Bearer", expires_in: ACCESS_TTL_S, refresh_token: refresh, scope: core.normaliseScopes(grant.scopes).join(" ") });
}

async function token(req: Request, b: Base, db: SupabaseClient, now: number): Promise<Response> {
  if (!(await hit(db, `mcp:token:${ipOf(req)}`, 60, "1 minute"))) return json(b, { error: "slow_down" }, 429, { "retry-after": retryAfter(now, 60) });
  const raw = await readBody(req);
  if (raw === null) return tooBig(b);
  const f = new URLSearchParams(raw);
  const clientId = f.get("client_id") ?? "";
  const resource = f.get("resource");
  if (resource !== null && resource !== b.resource) return oauthError(b, "invalid_target", `resource must be ${b.resource}.`);
  const grantCols = "grant:agent_grants(id, client_id, account_id, name, scopes, confirm_delete)";
  if (f.get("grant_type") === "authorization_code") {
    // Deleting it is what makes a code single-use, even under two racing requests.
    const { data: code } = await db.from("agent_codes").delete().eq("hash", await hashOf(f.get("code") ?? "")).select(`redirect_uri, challenge, resource, expires_at, ${grantCols}`).maybeSingle();
    const grant = code?.grant as unknown as GrantRow | null;
    if (!code || !grant || Date.parse(code.expires_at) <= now) return oauthError(b, "invalid_grant", "The code is wrong, used or expired.");
    if (grant.client_id !== clientId || code.redirect_uri !== f.get("redirect_uri")) return oauthError(b, "invalid_grant", "The code was issued to another client or redirect_uri.");
    const verifier = f.get("code_verifier") ?? "";
    if (!/^[A-Za-z0-9._~-]{43,128}$/.test(verifier) || b64url(await sha256(verifier)) !== code.challenge) return oauthError(b, "invalid_grant", "code_verifier doesn't match the code_challenge.");
    return issue(b, db, grant, code.resource, now);
  }
  if (f.get("grant_type") === "refresh_token") {
    const hash = await hashOf(f.get("refresh_token") ?? "");
    const { data: fresh } = await db.from("agent_tokens").update({ used_at: new Date(now).toISOString() })
      .eq("hash", hash).eq("kind", "refresh").is("used_at", null).select(`resource, expires_at, ${grantCols}`).maybeSingle();
    if (!fresh) {
      // Presented twice: someone else has a copy, so the whole connection goes (spec remote-mcp).
      const { data: used } = await db.from("agent_tokens").select("grant_id").eq("hash", hash).eq("kind", "refresh").maybeSingle();
      if (used) {
        await db.from("agent_grants").delete().eq("id", used.grant_id);
        console.warn(JSON.stringify({ mcp: "refresh-reuse", grant: used.grant_id, outcome: "revoked" }));
      }
      return oauthError(b, "invalid_grant", "The refresh token is wrong, used or revoked.");
    }
    const grant = fresh.grant as unknown as GrantRow | null;
    if (!grant || Date.parse(fresh.expires_at) <= now || grant.client_id !== clientId) return oauthError(b, "invalid_grant", "The refresh token expired or belongs to another client.");
    return issue(b, db, grant, fresh.resource, now);
  }
  return oauthError(b, "unsupported_grant_type", "grant_type must be authorization_code or refresh_token.");
}

/** Revoking any of a connection's tokens revokes the connection (RFC 7009 allows it); always 200. */
async function revoke(req: Request, b: Base, db: SupabaseClient, now: number): Promise<Response> {
  if (!(await hit(db, `mcp:revoke:${ipOf(req)}`, 60, "1 minute"))) return json(b, { error: "slow_down" }, 429, { "retry-after": retryAfter(now, 60) });
  const raw = await readBody(req);
  if (raw === null) return tooBig(b);
  const f = new URLSearchParams(raw);
  const { data } = await db.from("agent_tokens").select("grant_id").eq("hash", await hashOf(f.get("token") ?? "")).maybeSingle();
  if (data) await db.from("agent_grants").delete().eq("id", data.grant_id);
  return json(b, {});
}

// ---------- MCP ----------

async function grantOf(req: Request, b: Base, db: SupabaseClient, now: number): Promise<AgentGrant & { account: string } | Response> {
  const bearer = /^Bearer (\S+)$/.exec(req.headers.get("authorization") ?? "")?.[1];
  if (!bearer) return unauthorized(b, false);
  if (!(await hit(db, `mcp:tok:${ipOf(req)}`, 600, "1 minute"))) return json(b, { error: "rate_limited" }, 429, { "retry-after": retryAfter(now, 60) });
  const { data } = await db.from("agent_tokens").select("resource, expires_at, grant:agent_grants(id, account_id, name, scopes, confirm_delete)")
    .eq("hash", await hashOf(bearer)).eq("kind", "access").maybeSingle();
  const g = data?.grant as unknown as GrantRow | null;
  // A token for another resource (audience) is refused like a bad one.
  if (!data || !g || Date.parse(data.expires_at) <= now || data.resource !== b.resource) return unauthorized(b, true);
  return { id: g.id, name: g.name, kind: "remote", scopes: core.normaliseScopes(g.scopes), confirmDelete: g.confirm_delete !== false, account: g.account_id };
}

type Rpc = { jsonrpc?: unknown; id?: unknown; method?: unknown; params?: { name?: unknown; arguments?: unknown; protocolVersion?: unknown } };

const text = (t: string) => ({ type: "text", text: t });
const toolResult = (data: unknown, isError: boolean) =>
  ({ content: [text(core.DATA_NOTICE), text(isError ? String(data) : JSON.stringify(data, null, 2))], isError });

async function mcp(req: Request, b: Base, db: SupabaseClient, now: number): Promise<Response> {
  const grant = await grantOf(req, b, db, now);
  if (grant instanceof Response) return grant;
  // Each grant has its own budget, counted before the shared ceiling (D351).
  if (!(await hit(db, `mcp:${grant.id}`, CALLS_PER_MINUTE, "1 minute"))) return json(b, { error: "rate_limited" }, 429, { "retry-after": retryAfter(now, 60) });
  if (!(await hit(db, "mcp:all", 20_000, "1 minute"))) return json(b, { error: "rate_limited" }, 429, { "retry-after": retryAfter(now, 60) });
  await db.from("agent_grants").update({ last_used_at: new Date(now).toISOString() }).eq("id", grant.id);
  const raw = await readBody(req);
  if (raw === null) return tooBig(b);
  const msg = (parseJson(raw) ?? undefined) as Rpc | undefined;
  if (typeof msg !== "object" || msg === null || Array.isArray(msg)) return json(b, { jsonrpc: "2.0", id: null, error: { code: -32600, message: "Send one JSON-RPC request per POST." } }, 400);
  // A notification or a response to us: accepted, nothing to answer.
  if (msg.id === undefined || typeof msg.method !== "string") return new Response(null, { status: 202, headers: b.cors });
  const ok = (result: unknown) => json(b, { jsonrpc: "2.0", id: msg.id, result });
  const fail = (code: number, message: string) => json(b, { jsonrpc: "2.0", id: msg.id, error: { code, message } });
  switch (msg.method) {
    case "initialize": {
      const asked = msg.params?.protocolVersion;
      return ok({
        protocolVersion: typeof asked === "string" && PROTOCOLS.includes(asked) ? asked : PROTOCOLS[PROTOCOLS.length - 1],
        capabilities: { tools: {} }, serverInfo: { name: "momentum", version: "1" }, instructions: core.AGENT_INSTRUCTIONS,
      });
    }
    case "ping": return ok({});
    case "tools/list": return ok({ tools: core.toolsFor(grant.scopes) });
    case "tools/call": {
      const name = msg.params?.name;
      const op = typeof name === "string" && Object.hasOwn(core.TOOL_OP, name) ? core.TOOL_OP[name] : undefined;
      if (!op) return fail(-32602, `Unknown tool ${String(name)}.`);
      if (WRITE_OPS.has(op) && !(await hit(db, `mcp:w:${grant.id}`, WRITES_PER_DAY, "1 day"))) return json(b, { error: "rate_limited" }, 429, { "retry-after": retryAfter(now, 86_400) });
      let outcome = "ok";
      try {
        const c = await context(db, grant.account, grant);
        return ok(toolResult(await runTool(c, op, msg.params?.arguments ?? {}), false));
      } catch (e) {
        if (e instanceof core.AgentError) {
          outcome = "refused";
          return ok(toolResult(e.message, true));
        }
        outcome = "error";
        console.error(e);
        return ok(toolResult("Something went wrong on Momentum's server. Try again in a moment.", true));
      } finally {
        console.info(JSON.stringify({ mcp: "call", grant: grant.id, tool: name, outcome }));
      }
    }
    default: return fail(-32601, `Method not found: ${msg.method}.`);
  }
}

// ---------- routing ----------

export async function handle(req: Request, env: Env, opts: Opts = {}): Promise<Response> {
  const resource = (env.MCP_PUBLIC_URL ?? `${env.SUPABASE_URL ?? ""}/functions/v1/mcp`).replace(/\/+$/, "");
  const self = new URL(resource).origin;
  const origin = req.headers.get("origin");
  const cors: Record<string, string> = origin ? {
    "access-control-allow-origin": origin, vary: "origin",
    "access-control-allow-headers": "authorization, content-type, mcp-protocol-version",
    "access-control-allow-methods": "GET, POST, OPTIONS", "access-control-expose-headers": "www-authenticate, retry-after",
  } : {};
  const b: Base = { resource, origin: self, cors };
  // A web page that isn't a known agent client can't call in from a browser.
  if (origin && origin !== self && !ALLOWED_ORIGINS.includes(origin)) return new Response(JSON.stringify({ error: "origin not allowed" }), { status: 403, headers: { "content-type": "application/json" } });
  const path = new URL(req.url).pathname.replace(/^.*?\/mcp(?=\/|$)/, "").replace(/\/+$/, "");
  const db = createClient(env.SUPABASE_URL ?? "", env.SUPABASE_SERVICE_ROLE_KEY ?? "", { auth: { persistSession: false, autoRefreshToken: false } });
  const now = opts.now?.() ?? Date.now();
  try {
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    if (req.method === "GET" && path.startsWith("/.well-known/oauth-protected-resource")) return json(b, resourceMetadata(b));
    if (req.method === "GET" && path.startsWith("/.well-known/oauth-authorization-server")) return json(b, serverMetadata(b));
    if (path === "/authorize" && req.method === "GET") return await approvalPage(new URL(req.url), db, resource, env.SUPABASE_URL ?? "", env.SUPABASE_ANON_KEY ?? "");
    if (req.method === "POST" && path === "/register") return await register(req, b, db, now);
    // Only the approval page (this function's own origin) answers the user; agent web clients never call these.
    if (path.startsWith("/authorize") && origin && origin !== self) return oauthError(b, "invalid_request", "Approve from the Momentum approval page.", 403);
    if (req.method === "POST" && path === "/authorize/csrf") return await csrf(req, b, db, now);
    if (req.method === "POST" && path === "/authorize") return await authorize(req, b, db, now);
    if (req.method === "POST" && path === "/token") return await token(req, b, db, now);
    if (req.method === "POST" && path === "/revoke") return await revoke(req, b, db, now);
    if (path === "") return req.method === "POST" ? await mcp(req, b, db, now) : new Response(null, { status: 405, headers: { allow: "POST", ...cors } });
    return json(b, { error: "not found" }, 404);
  } catch (e) {
    console.error(e);
    return json(b, { error: "server_error" }, 500);
  }
}
