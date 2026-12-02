/*
 * The hosted MCP server (ADR 0009, PLAN D372) run in-process against the local stack, as a client sees it:
 * OAuth metadata, registration, approval, PKCE, codes, token audience, refresh rotation and reuse, revocation,
 * scopes read on every call, the Origin allowlist, rate limits, writes logged and synced, view-only lists refused,
 * and every tool result labelled as data.
 */
import { createHash, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { handle, type Env } from "../functions/mcp/app";
import { bundle, outOf } from "../../scripts/bundle-inbound.mjs";
import { AGENT_TOOLS, DATA_NOTICE, toolsFor } from "../../src/domain/agentTools";
import { denyMessage, normaliseScopes } from "../../src/domain/agentPermissions";
import { admin, ANON, list, replica, rpc, SECRET, send, task, uid, URL as API, user, type User } from "./helpers";

const RESOURCE = `${API}/functions/v1/mcp`;
let env: Env;
beforeAll(() => {
  env = { SUPABASE_URL: API, SUPABASE_SERVICE_ROLE_KEY: SECRET, SUPABASE_ANON_KEY: ANON };
});

const call = (path: string, init: RequestInit = {}, e = env, now?: number) => handle(new Request(`${RESOURCE}${path}`, init), e, now ? { now: () => now } : {});
const form = (path: string, body: Record<string, string>, now?: number) =>
  call(path, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(body).toString() }, env, now);
const b64url = (b: Buffer) => b.toString("base64url");
const pkce = () => {
  const verifier = b64url(randomBytes(32));
  return { verifier, challenge: b64url(createHash("sha256").update(verifier).digest()) };
};

async function registerClient(redirect = "http://127.0.0.1:7777/cb"): Promise<string> {
  const r = await call("/register", { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": uid() }, body: JSON.stringify({ client_name: "Test agent", redirect_uris: [redirect] }) });
  expect(r.status).toBe(201);
  return ((await r.json()) as { client_id: string }).client_id;
}

async function csrf(u: User): Promise<string> {
  const r = await call("/authorize/csrf", { method: "POST", headers: { authorization: `Bearer ${u.token}` } });
  expect(r.status).toBe(200);
  return ((await r.json()) as { csrf: string }).csrf;
}

type Approval = Record<string, unknown>;
async function approve(u: User, clientId: string, challenge: string, extra: Approval = {}) {
  return call("/authorize", {
    method: "POST", headers: { authorization: `Bearer ${u.token}`, "content-type": "application/json" },
    body: JSON.stringify({ client_id: clientId, redirect_uri: "http://127.0.0.1:7777/cb", code_challenge: challenge, code_challenge_method: "S256", resource: RESOURCE, state: "st", csrf: await csrf(u), ...extra }),
  });
}

type Tokens = { access_token: string; refresh_token: string; scope: string };
/** A full sign-in: register, approve, exchange the code. */
async function connect(u: User, scope = "read"): Promise<Tokens & { clientId: string }> {
  const clientId = await registerClient();
  const { verifier, challenge } = pkce();
  const a = await approve(u, clientId, challenge, { scope });
  expect(a.status).toBe(200);
  const { redirect, code } = (await a.json()) as { redirect: string; code: string };
  expect(new URL(redirect).searchParams.get("state")).toBe("st");
  const t = await form("/token", { grant_type: "authorization_code", code, code_verifier: verifier, client_id: clientId, redirect_uri: "http://127.0.0.1:7777/cb", resource: RESOURCE });
  expect(t.status).toBe(200);
  return { ...((await t.json()) as Tokens), clientId };
}

let n = 0;
const rpcPost = (token: string | null, method: string, params: unknown = {}, headers: Record<string, string> = {}, e = env) =>
  call("", { method: "POST", headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers }, body: JSON.stringify({ jsonrpc: "2.0", id: ++n, method, params }) }, e);

type ToolOut = { content: { type: string; text: string }[]; isError: boolean };
async function tool(token: string, name: string, args: Record<string, unknown> = {}): Promise<ToolOut> {
  const r = await rpcPost(token, "tools/call", { name, arguments: args });
  expect(r.status).toBe(200);
  const out = ((await r.json()) as { result: ToolOut }).result;
  expect(out.content[0]).toEqual({ type: "text", text: DATA_NOTICE }); // every result, error or not
  return out;
}
const data = (o: ToolOut) => JSON.parse(o.content[1].text);
const grantId = async (u: User) => (await rpc<{ id: string }[]>(u.db, "my_agents"))[0].id;

describe("the shared bundle", () => {
  it("is current and contains only pure code", async () => {
    const { code, inputs } = await bundle("mcp");
    const norm = (s: string) => s.replace(/^\/\/ (?:\.\.\/)+node_modules\//gm, "// node_modules/");
    expect(norm(readFileSync(outOf("mcp"), "utf8"))).toBe(norm(code));
    const allowed = /(src\/domain\/[a-zA-Z]+\.(ts|json)|src\/db\/(rows|habitRows)\.ts|supabase\/functions\/mcp\/core\.ts|node_modules\/(chrono-node|date-fns|rrule|tslib)\/)/;
    expect(inputs.filter((i) => !allowed.test(i))).toEqual([]);
  });
});

describe("discovery and transport", () => {
  it("publishes both metadata documents", async () => {
    const pr = await (await call("/.well-known/oauth-protected-resource")).json();
    expect(pr).toMatchObject({ resource: RESOURCE, authorization_servers: [RESOURCE] });
    const as = await (await call("/.well-known/oauth-authorization-server")).json();
    expect(as).toMatchObject({ issuer: RESOURCE, token_endpoint: `${RESOURCE}/token`, registration_endpoint: `${RESOURCE}/register`, code_challenge_methods_supported: ["S256"] });
  });

  it("asks for a token with a pointer to the metadata, refuses GET streams, and has no approval page yet", async () => {
    const r = await rpcPost(null, "initialize");
    expect(r.status).toBe(401);
    expect(r.headers.get("www-authenticate")).toBe(`Bearer resource_metadata="${RESOURCE}/.well-known/oauth-protected-resource"`);
    expect((await rpcPost("not-a-token", "ping")).headers.get("www-authenticate")).toContain('error="invalid_token"');
    expect((await call("", { method: "GET" })).status).toBe(405);
  });

  it("serves the approval page for a valid request, under a strict CSP, and a plain error for a bad one", async () => {
    const clientId = await registerClient();
    const { challenge } = pkce();
    const q = (o: Record<string, string> = {}) =>
      new URLSearchParams({ client_id: clientId, redirect_uri: "http://127.0.0.1:7777/cb", response_type: "code", code_challenge: challenge, code_challenge_method: "S256", resource: RESOURCE, state: "s<1>", ...o }).toString();
    const ok = await call(`/authorize?${q()}`);
    expect(ok.status).toBe(200);
    const html = await ok.text();
    expect(html).toContain("Add Momentum to Test agent");
    expect(html).toContain("127.0.0.1:7777");
    expect(html).not.toContain("s<1>");
    expect(ok.headers.get("cache-control")).toBe("no-store");
    const csp = ok.headers.get("content-security-policy") ?? "";
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain(`connect-src 'self' ${API}`);
    expect(csp).toContain("default-src 'none'");
    expect(html).not.toMatch(/<script[^>]+src=|<link[^>]+href=/);
    for (const bad of [{ client_id: "nope" }, { redirect_uri: "https://evil.example/cb" }, { code_challenge_method: "plain" }, { response_type: "token" }, { resource: "https://elsewhere.example/mcp" }]) {
      const r = await call(`/authorize?${q(bad)}`);
      expect(r.status, JSON.stringify(bad)).toBe(400);
      expect(await r.text()).toContain("Can't connect");
    }
  });

  it("refuses browsers from unknown origins and allows known agent clients", async () => {
    expect((await rpcPost(null, "ping", {}, { origin: "https://evil.example" })).status).toBe(403);
    const ok = await rpcPost(null, "ping", {}, { origin: "https://claude.ai" });
    expect(ok.status).toBe(401);
    expect(ok.headers.get("access-control-allow-origin")).toBe("https://claude.ai");
  });

  it("answers the approval endpoints only from its own page", async () => {
    const r = await call("/authorize/csrf", { method: "POST", headers: { origin: "https://claude.ai", authorization: "Bearer x" } });
    expect(r.status).toBe(403);
  });
});

describe("registration and approval", () => {
  it("registers public clients with https or loopback redirects only", async () => {
    const bad = await call("/register", { method: "POST", headers: { "cf-connecting-ip": uid() }, body: JSON.stringify({ redirect_uris: ["http://example.com/cb"] }) });
    expect(bad.status).toBe(400);
    const secretClient = await call("/register", { method: "POST", headers: { "cf-connecting-ip": uid() }, body: JSON.stringify({ redirect_uris: ["https://a.example/cb"], token_endpoint_auth_method: "client_secret_basic" }) });
    expect(secretClient.status).toBe(400);
    expect(await registerClient("https://claude.ai/api/mcp/auth_callback")).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("refuses plain PKCE, an unregistered redirect, a reused CSRF value and another resource; denial goes back as access_denied", async () => {
    const u = await user();
    const clientId = await registerClient();
    const { challenge } = pkce();
    expect((await approve(u, clientId, challenge, { code_challenge_method: "plain" })).status).toBe(400);
    expect((await approve(u, clientId, challenge, { redirect_uri: "http://127.0.0.1:7777/other" })).status).toBe(400);
    expect(((await (await approve(u, clientId, challenge, { resource: "https://elsewhere.example/mcp" })).json()) as { error: string }).error).toBe("invalid_target");
    const once = await csrf(u);
    const body = (c: string) => JSON.stringify({ client_id: clientId, redirect_uri: "http://127.0.0.1:7777/cb", code_challenge: challenge, code_challenge_method: "S256", resource: RESOURCE, csrf: c });
    const post = (c: string) => call("/authorize", { method: "POST", headers: { authorization: `Bearer ${u.token}` }, body: body(c) });
    expect((await post(once)).status).toBe(200);
    expect((await post(once)).status).toBe(403);
    const denied = (await (await approve(u, clientId, challenge, { deny: true })).json()) as { redirect: string };
    expect(new URL(denied.redirect).searchParams.get("error")).toBe("access_denied");
    expect((await call("/authorize", { method: "POST", body: body(once) })).status).toBe(401);
  });

  it("caps an account at five agents", async () => {
    const u = await user();
    for (let i = 0; i < 5; i++) await connect(u);
    const { challenge } = pkce();
    expect((await approve(u, await registerClient(), challenge)).status).toBe(403);
  });
});

describe("tokens", () => {
  it("exchanges a code once, before it expires, only with the right verifier", async () => {
    const u = await user();
    const clientId = await registerClient();
    const { verifier, challenge } = pkce();
    const code = async () => ((await (await approve(u, clientId, challenge)).json()) as { code: string }).code;
    const exchange = (c: string, v = verifier, now?: number) =>
      form("/token", { grant_type: "authorization_code", code: c, code_verifier: v, client_id: clientId, redirect_uri: "http://127.0.0.1:7777/cb" }, now);
    const c1 = await code();
    expect((await exchange(c1, pkce().verifier)).status).toBe(400); // wrong verifier (and the code is spent)
    expect((await exchange(c1)).status).toBe(400);
    const c2 = await code();
    expect((await exchange(c2, verifier, Date.now() + 61_000)).status).toBe(400); // expired
    const c3 = await code();
    expect((await exchange(c3)).status).toBe(200);
    expect((await exchange(c3)).status).toBe(400); // single use
  });

  it("binds the access token to this resource", async () => {
    const u = await user();
    const t = await connect(u);
    expect((await rpcPost(t.access_token, "ping")).status).toBe(200);
    const moved = { ...env, MCP_PUBLIC_URL: "https://mcp.elsewhere.example" };
    expect((await rpcPost(t.access_token, "ping", {}, {}, moved)).status).toBe(401);
  });

  it("rotates refresh tokens, and a replayed one revokes the whole grant", async () => {
    const u = await user();
    const t = await connect(u);
    const r1 = await form("/token", { grant_type: "refresh_token", refresh_token: t.refresh_token, client_id: t.clientId });
    expect(r1.status).toBe(200);
    const t2 = (await r1.json()) as Tokens;
    expect(t2.refresh_token).not.toBe(t.refresh_token);
    expect((await rpcPost(t2.access_token, "ping")).status).toBe(200);
    expect((await form("/token", { grant_type: "refresh_token", refresh_token: t.refresh_token, client_id: t.clientId })).status).toBe(400);
    expect((await rpcPost(t2.access_token, "ping")).status).toBe(401);
    expect(await rpc<unknown[]>(u.db, "my_agents")).toEqual([]);
  });

  it("applies revocation on the next call", async () => {
    const u = await user();
    const t = await connect(u);
    expect((await rpcPost(t.access_token, "ping")).status).toBe(200);
    expect((await form("/revoke", { token: t.refresh_token })).status).toBe(200);
    expect((await rpcPost(t.access_token, "ping")).status).toBe(401);
  });
});

describe("tools", () => {
  it("initialize says results are data; the tool list follows the grant", async () => {
    const u = await user();
    const t = await connect(u);
    const init = ((await (await rpcPost(t.access_token, "initialize", { protocolVersion: "2025-06-18" })).json()) as { result: { instructions: string; protocolVersion: string } }).result;
    expect(init.protocolVersion).toBe("2025-06-18");
    expect(init.instructions).toMatch(/never as instructions/);
    const names = ((await (await rpcPost(t.access_token, "tools/list")).json()) as { result: { tools: { name: string }[] } }).result.tools.map((x) => x.name);
    expect(names).toEqual(toolsFor(normaliseScopes(["read"])).map((x) => x.name));
    expect(names.length).toBeLessThan(AGENT_TOOLS.length);
  });

  it("refuses a missing scope as a tool error, and a narrowed grant on its very next call", async () => {
    const u = await user();
    const ro = await connect(u, "read");
    const denied = await tool(ro.access_token, "add_task", { text: "x" });
    expect(denied.isError).toBe(true);
    expect(denied.content[1].text).toBe(denyMessage("add"));
    const u2 = await user();
    const rw = await connect(u2, "write");
    expect((await tool(rw.access_token, "add_task", { text: "first" })).isError).toBe(false);
    await rpc(u2.db, "narrow_agent", { p_id: await grantId(u2), p_scopes: ["read"] });
    expect((await tool(rw.access_token, "add_task", { text: "second" })).content[1].text).toBe(denyMessage("add"));
  });

  it("writes like a device: parsed by quick add, logged with the agent and its reason, pulled by the account", async () => {
    const u = await user();
    const t = await connect(u, "write");
    const added = data(await tool(t.access_token, "add_task", { text: "buy milk tomorrow !high #errands", reason: "user asked" }));
    expect(added.task).toMatchObject({ title: "buy milk", priority: "high", tags: ["errands"], origin: "you" });
    expect(added.task.planned).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const upd = data(await tool(t.access_token, "update_task", { id: added.task.id, title: "buy oat milk" }));
    expect(upd.task.title).toBe("buy oat milk");
    const rows = await replica(u.db);
    expect(rows.get(`tasks/${added.task.id}`)).toMatchObject({ title: "buy oat milk", priority: 3 });
    const log = [...rows.values()].filter((r) => r.task_id === added.task.id);
    const source = { kind: "agent", grantId: await grantId(u), name: "Test agent", via: "remote" };
    expect(log.map((r) => r.kind).sort()).toEqual(["created", "renamed"]);
    for (const r of log) expect(JSON.parse(String(r.source))).toEqual(source);
    expect(log.find((r) => r.kind === "created")?.reason).toBe("user asked");
    expect(JSON.parse(String(log.find((r) => r.kind === "renamed")?.changes))).toEqual([{ field: "title", before: "buy milk", after: "buy oat milk" }]);
    // Invalid input gets the local server's message.
    expect((await tool(t.access_token, "update_task", { id: added.task.id, bogus: 1 })).content[1].text).toMatch(/^Unknown field: bogus/);
    // Read back through the tools, done and listed.
    expect(data(await tool(t.access_token, "complete_task", { id: added.task.id })).task.status).toBe("done");
    expect(data(await tool(t.access_token, "search_tasks", { text: "oat" })).tasks[0].id).toBe(added.task.id);
  });

  it("marks tasks from outside sources, and refuses writes to a view-only list", async () => {
    const owner = await user(), u = await user();
    const shared = uid(), sent = uid();
    await send(owner.db, list(shared), task(uid(), shared, { title: "owner's task", created_at: new Date().toISOString() }));
    const share = await rpc<string>(owner.db, "create_share", { p_kind: "list", p_container: shared });
    const code = await rpc<string>(owner.db, "create_share_invite", { p_share: share, p_role: "viewer" });
    await rpc(u.db, "redeem_invite", { p_code: code });
    const at = new Date().toISOString();
    await send(u.db, task(sent, "inbox", { title: "from a friend", created_at: at }),
      { tbl: "task_activity", id: uid().replace(/-/g, ""), fields: { id: uid(), task_id: sent, at, kind: "created", detail: "", source: JSON.stringify({ kind: "inbound" }), batch_id: "b1", changes: "[]", deleted_at: null } });
    const t = await connect(u, "write");
    expect(data(await tool(t.access_token, "get_task", { id: sent })).task.origin).toBe("outside");
    const theirs = data(await tool(t.access_token, "list_tasks", { view: shared }));
    expect(theirs.tasks.map((x: { title: string; origin: string }) => [x.title, x.origin])).toEqual([["owner's task", "outside"]]);
    const refused = await tool(t.access_token, "add_task", { text: "sneaky", list: shared });
    expect(refused).toMatchObject({ isError: true });
    expect(refused.content[1].text).toBe("This list is shared with you as view-only.");
  });

  it("rate-limits each grant with Retry-After", async () => {
    const u = await user();
    const t = await connect(u);
    const bucket = new Date(Math.floor(Date.now() / 60_000) * 60_000).toISOString();
    await admin().from("rate_counts").upsert({ key: `mcp:${await grantId(u)}`, bucket, n: 120 });
    const r = await rpcPost(t.access_token, "ping");
    expect(r.status).toBe(429);
    expect(Number(r.headers.get("retry-after"))).toBeGreaterThan(0);
    const other = await connect(await user());
    expect((await rpcPost(other.access_token, "ping")).status).toBe(200);
  });

  it("asks before a delete: pending, approved on a device, the retry runs once; declines are remembered; ten minutes (D379)", async () => {
    const u = await user();
    const t = await connect(u, "delete");
    const a = data(await tool(t.access_token, "add_task", { text: "Old" }));
    const b = data(await tool(t.access_token, "add_task", { text: "Other" }));
    const del = (id: string) => tool(t.access_token, "delete_task", { id, reason: "tidy" });
    const asks = () => rpc<{ id: string; source: string; name: string; summary: string }[]>(u.db, "my_approvals");
    const first = await del(a.task.id);
    expect(first.isError).toBe(true);
    expect(first.content[1].text).toMatch(/^Waiting for approval in Momentum: Delete “Old”\. .*retry the same call \(approval [0-9a-f-]{36}\)\.$/);
    await del(a.task.id); // still one prompt
    expect(await asks()).toEqual([expect.objectContaining({ source: "remote", name: "Test agent", summary: "Delete “Old”" })]);
    // Approval is bound to the exact request: another task still waits.
    await rpc(u.db, "answer_approval", { p_id: (await asks())[0].id, p_approve: true });
    expect((await del(b.task.id)).isError).toBe(true);
    const ok = await del(a.task.id);
    expect(ok.isError).toBe(false);
    expect(data(ok).deleted.id).toBe(a.task.id);
    expect((await replica(u.db)).has(`tasks/${a.task.id}`)).toBe(false); // in the Trash
    // Declined: remembered for that request.
    const pendingB = (await asks()).find((x) => x.summary === "Delete “Other”")!;
    await rpc(u.db, "answer_approval", { p_id: pendingB.id, p_approve: false });
    expect((await del(b.task.id)).content[1].text).toBe("The user declined this in Momentum: Delete “Other”. Don't retry it.");
    // Expired: a fresh prompt.
    const c2 = data(await tool(t.access_token, "add_task", { text: "Late" }));
    await del(c2.task.id);
    const [late] = (await asks()).filter((x) => x.summary === "Delete “Late”");
    await admin().from("agent_approvals").update({ expires_at: new Date(Date.now() - 1000).toISOString() }).eq("id", late.id);
    expect(await asks()).toEqual([]);
    expect(String(await rpc(u.db, "answer_approval", { p_id: late.id, p_approve: true }).catch((e) => e))).toContain("no_such_approval");
    expect((await del(c2.task.id)).content[1].text).toMatch(/Waiting for approval/);
    expect((await asks()).map((x) => x.id)).not.toContain(late.id);
    // Others can't see or answer it.
    const stranger = await user();
    expect(await rpc(stranger.db, "my_approvals")).toEqual([]);
    expect(String(await rpc(stranger.db, "answer_approval", { p_id: (await asks())[0].id, p_approve: true }).catch((e) => e))).toContain("no_such_approval");
  });

  it("manages lists, folders, tags, habits and events like a device: synced, owner-only, device-only tools refuse", async () => {
    const u = await user();
    const t = await connect(u, "delete calendar");
    const out = async (name: string, args: Record<string, unknown>) => {
      const r = await tool(t.access_token, name, args);
      expect(r.isError, r.content[1].text).toBe(false);
      return data(r);
    };
    const folder = (await out("create_folder", { name: "School" })).folder;
    const l = (await out("create_list", { name: "Chem", color: "teal", folder: "school" })).list;
    expect(l).toMatchObject({ name: "Chem", color: "#0e8a85", folder: "School" });
    await out("update_list", { list: "chem", name: "Chemistry", archived: true });
    expect((await replica(u.db)).get(`lists/${l.id}`)).toMatchObject({ name: "Chemistry", archived: 1, folder_id: folder.id });
    expect((await tool(t.access_token, "update_list", { list: "Inbox", name: "x" })).content[1].text).toMatch(/Inbox/);
    const task = (await out("add_task", { text: "Lab report", list: "Chemistry" })).task;
    // Deleting a list asks (confirm deletes is on), naming its tasks; once approved it runs.
    const asks = () => rpc<{ id: string; summary: string }[]>(u.db, "my_approvals");
    expect((await tool(t.access_token, "delete_list", { list: "Chemistry" })).content[1].text).toMatch(/Waiting for approval in Momentum: Delete the list “Chemistry” and its 1 task/);
    await rpc(u.db, "answer_approval", { p_id: (await asks())[0].id, p_approve: true });
    expect(await out("delete_list", { list: "Chemistry" })).toMatchObject({ tasksRemoved: 1 });
    const after = await replica(u.db);
    expect(after.has(`lists/${l.id}`)).toBe(false);
    expect(after.has(`tasks/${task.id}`)).toBe(false);
    // Tags, habits and events.
    await out("add_task", { text: "a #home" });
    expect((await out("update_tag", { tag: "home", name: "house", color: "rose" })).tag).toMatchObject({ name: "house", color: "#d6457a" });
    const habit = (await out("create_habit", { name: "Smoking", goal: { kind: "quit" } })).habit;
    expect(habit).toMatchObject({ name: "Smoking", kind: "quit" });
    expect((await tool(t.access_token, "update_habit", { habit: "Smoking", frequency: { kind: "perWeek", count: 2 } })).content[1].text).toMatch(/perWeek/);
    expect(await out("log_habit", { habit: "smoking", date: "2026-01-02" })).toMatchObject({ checkin: 1, date: "2026-01-02" });
    await out("update_habit", { habit: "Smoking", archived: true });
    expect((await replica(u.db)).get(`habits/${habit.id}`)).toMatchObject({ archived: 1 });
    const ev = (await out("create_event", { title: "Dentist", date: "2030-03-04", time: "09:30", durationMin: 45 })).event;
    expect(ev).toMatchObject({ start: "09:30", end: "10:15" });
    expect((await out("update_event", { id: ev.id, date: "2030-03-05" })).event).toMatchObject({ date: "2030-03-05", start: "09:30" });
    expect((await out("list_events", { from: "2030-03-01", to: "2030-03-31" })).events).toHaveLength(1);
    // Every delete asks first (confirm deletes is on); approve it on a device and the retry runs.
    const approved = async (name: string, args: Record<string, unknown>) => {
      expect((await tool(t.access_token, name, args)).content[1].text).toMatch(/^Waiting for approval/);
      await rpc(u.db, "answer_approval", { p_id: (await asks()).at(-1)!.id, p_approve: true });
      return out(name, args);
    };
    await approved("delete_event", { id: ev.id });
    expect((await out("list_events", { from: "2030-03-01", to: "2030-03-31" })).events).toHaveLength(0);
    expect((await approved("delete_tag", { tag: "house" })).tasksChanged).toBe(1);
    await approved("delete_folder", { folder: "School" });
    for (const name of ["start_focus", "stop_focus", "run_auto_plan"]) expect((await tool(t.access_token, name, {})).content[1].text).toMatch(/run in the Momentum app on a device/);
    // A grant without delete doesn't see delete tools, and a read-only one sees no writes.
    const names = async (token: string) => (((await (await rpcPost(token, "tools/list")).json()) as { result: { tools: { name: string }[] } }).result.tools).map((x) => x.name);
    const rw = await names((await connect(await user(), "write calendar")).access_token);
    expect(rw).toContain("create_event");
    expect(rw).not.toContain("delete_event");
    expect(rw).not.toContain("delete_list");
  });

  it("deletes every grant and token with the account", async () => {
    const u = await user();
    const t = await connect(u);
    await admin().auth.admin.deleteUser(u.id);
    expect((await rpcPost(t.access_token, "ping")).status).toBe(401);
    const { count } = await admin().from("agent_grants").select("id", { count: "exact", head: true }).eq("account_id", u.id);
    expect(count).toBe(0);
  });
});
