/*
 * The approval page (PLAN D380; spec remote-mcp.md "Authorization server inside the function"): one self-contained
 * HTML page, so there is nothing to host and nothing external to load. The query is checked here first, so a bad
 * request never reaches a sign-in form. The page signs in with Supabase Auth's REST endpoints (email code), keeps the
 * session in memory only, then calls this function's own /authorize/csrf and /authorize.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KNOWN_HOSTS = ["claude.ai", "claude.com", "localhost", "127.0.0.1", "[::1]"];
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// Token values copied from src/styles/tokens.css (light, and dark on the OS setting).
const CSS = `
:root{color-scheme:light dark;--bg:#F6F5F2;--surface:#FDFCFA;--surface-2:#F0EEEA;--border:#E5E2DC;--control-border:#8A857C;--fg:#1F1D1A;--fg-2:#4A4640;--muted:#6B665E;--accent:#5151CC;--accent-hover:#4949B8;--accent-fg:#FFFFFF;--accent-soft:#EFEEF6;--accent-text:#5151CC;--danger:#C8352A;--danger-soft:#FAEBE8}
@media (prefers-color-scheme:dark){:root{--bg:#141519;--surface:#1B1D22;--surface-2:#24262C;--border:#2E3037;--control-border:#6E7079;--fg:#ECEAE5;--fg-2:#BEBBB5;--muted:#8F8D88;--accent:#9C9CF2;--accent-hover:#AAAAF4;--accent-fg:#141519;--accent-soft:#323447;--accent-text:#9C9CF2;--danger:#EF6C5C;--danger-soft:#362624}}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;display:grid;place-items:center;padding:16px;background:var(--bg);color:var(--fg);font:14px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
main{width:100%;max-width:420px;background:var(--surface);border:1px solid var(--border);border-radius:14px;padding:24px}
h1{margin:0 0 4px;font-size:20px;font-weight:600}
p{margin:0 0 16px;color:var(--fg-2)}
.muted{color:var(--muted);font-size:12px}
label.f{display:block;font-weight:500;margin-bottom:4px}
input[type=email],input[type=text]{width:100%;height:36px;padding:0 10px;margin-bottom:12px;background:var(--surface);color:var(--fg);border:1px solid var(--control-border);border-radius:6px;font:inherit}
button{height:36px;padding:0 14px;border-radius:6px;border:1px solid var(--border);background:var(--surface-2);color:var(--fg);font:inherit;font-weight:500;cursor:pointer}
button.primary{background:var(--accent);border-color:var(--accent);color:var(--accent-fg)}
button.primary:hover{background:var(--accent-hover)}
button:disabled{opacity:.6;cursor:default}
:focus-visible{outline:2px solid var(--accent-text);outline-offset:2px}
.row{display:flex;gap:8px;justify-content:flex-end;margin-top:16px}
.opt{display:flex;gap:10px;align-items:flex-start;padding:8px 10px;border-radius:6px;cursor:pointer}
.opt:hover{background:var(--surface-2)}
.opt input{margin-top:3px;accent-color:var(--accent)}
.opt b{display:block;font-weight:500}
fieldset{border:0;padding:0;margin:0 0 8px}
legend{font-weight:500;padding:0;margin-bottom:4px}
.err{margin:0 0 12px;padding:8px 10px;border-radius:6px;background:var(--danger-soft);color:var(--danger)}
.host{font-weight:600;color:var(--fg)}
[hidden]{display:none!important}
`;

const page = (status: number, title: string, body: string, nonce: string, connect: string): Response =>
  new Response(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(title)}</title><style nonce="${nonce}">${CSS}</style></head><body>${body}</body></html>`,
    {
      status,
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "no-store",
        "content-security-policy": `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; connect-src 'self' ${connect}; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
        "x-content-type-options": "nosniff",
        "referrer-policy": "no-referrer",
      },
    },
  );

const SCRIPT = `
const $=(i)=>document.getElementById(i),app=document.querySelector("main").dataset,S={token:"",email:""};
const say=(m)=>{const e=$("err");e.textContent=m;e.hidden=!m};
const show=(id)=>{for(const s of ["s-email","s-code","s-ok"])$(s).hidden=s!==id;say("")};
const auth=async(path,body)=>{const r=await fetch(app.supabase+"/auth/v1/"+path,{method:"POST",headers:{apikey:app.key,"content-type":"application/json"},body:JSON.stringify(body)});const j=await r.json().catch(()=>({}));if(!r.ok)throw new Error(j.msg||j.error_description||"That didn't work. Try again.");return j};
$("f-email").onsubmit=async(e)=>{e.preventDefault();const b=e.submitter;b.disabled=true;try{S.email=$("email").value.trim();await auth("otp",{email:S.email,create_user:true});show("s-code");$("code").focus()}catch(x){say(x.message)}b.disabled=false};
$("f-code").onsubmit=async(e)=>{e.preventDefault();const b=e.submitter;b.disabled=true;try{const j=await auth("verify",{type:"email",email:S.email,token:$("code").value.trim()});S.token=j.access_token;show("s-ok");$("allow").focus()}catch(x){say(x.message)}b.disabled=false};
$("back").onclick=()=>show("s-email");
const lock=(on)=>{for(const b of document.querySelectorAll("#s-ok button"))b.disabled=on};
const answer=async(deny)=>{lock(true);try{const h={authorization:"Bearer "+S.token,"content-type":"application/json"};
const c=await(await fetch(app.base+"/authorize/csrf",{method:"POST",headers:h})).json();if(!c.csrf)throw new Error(c.error_description||"Sign in again.");
const lvl=document.querySelector("input[name=level]:checked").value,scope=[lvl].concat($("cal").checked?["calendar"]:[]).join(" ");
const r=await fetch(app.base+"/authorize",{method:"POST",headers:h,body:JSON.stringify({client_id:app.client,redirect_uri:app.redirect,code_challenge:app.challenge,code_challenge_method:"S256",resource:app.base,state:app.state||undefined,scope,csrf:c.csrf,deny})});
const j=await r.json();if(!j.redirect)throw new Error(j.error_description||"Couldn't finish. Start again from the agent.");location.replace(j.redirect)}catch(x){say(x.message);lock(false)}};
$("allow").onclick=()=>answer(false);$("deny").onclick=()=>answer(true);
`;

/** GET /authorize: validate the query, then serve the page (or a plain error page). */
export async function approvalPage(url: URL, db: SupabaseClient, base: string, supabaseUrl: string, anonKey: string): Promise<Response> {
  const nonce = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))));
  const q = url.searchParams;
  const fail = (why: string) =>
    page(400, "Can't connect", `<main><h1>Can't connect this agent</h1><p>${esc(why)}</p><p class="muted">Close this tab and start again from the agent.</p></main>`, nonce, supabaseUrl);
  const clientId = q.get("client_id") ?? "";
  if (!UUID.test(clientId)) return fail("The agent didn't say who it is.");
  const { data: client } = await db.from("agent_clients").select("id, name, redirect_uris").eq("id", clientId).maybeSingle();
  if (!client) return fail("Momentum doesn't know this agent.");
  const redirect = q.get("redirect_uri") ?? "";
  if (!(client.redirect_uris as string[]).includes(redirect)) return fail("The agent asked to return to an address it didn't register.");
  if (q.get("response_type") !== "code") return fail("The request isn't an authorization-code request.");
  if (q.get("code_challenge_method") !== "S256" || !/^[A-Za-z0-9_-]{43}$/.test(q.get("code_challenge") ?? "")) return fail("The request lacks a PKCE (S256) challenge.");
  if (q.get("resource") && q.get("resource") !== base) return fail("The request is for a different server.");
  if (!anonKey) return fail("Sign-in isn't set up on this server.");
  const host = new URL(redirect).hostname;
  const known = KNOWN_HOSTS.some((h) => host === h || host.endsWith(`.${h}`)) && !host.includes("localhost.");
  const data = (o: Record<string, string>) => Object.entries(o).map(([k, v]) => ` data-${k}="${esc(v)}"`).join("");
  const body = `<main${data({ base, supabase: supabaseUrl, key: anonKey, client: client.id, redirect, challenge: q.get("code_challenge") ?? "", state: q.get("state") ?? "" })}>
<h1>Add Momentum to ${esc(client.name)}</h1>
<p>Redirects to <span class="host">${esc(host)}</span>${known ? "" : ` <b>Unverified app</b>`}</p>
<p id="err" class="err" role="alert" hidden></p>
<section id="s-email"><p>Sign in to your Momentum account to continue. We email you a code.</p>
<form id="f-email"><label class="f" for="email">Email</label><input id="email" type="email" autocomplete="email" required autofocus><button class="primary" type="submit">Send code</button></form></section>
<section id="s-code" hidden><p>Enter the code we emailed you.</p>
<form id="f-code"><label class="f" for="code">Code</label><input id="code" type="text" inputmode="numeric" autocomplete="one-time-code" required>
<button class="primary" type="submit">Continue</button> <button type="button" id="back">Use another email</button></form></section>
<section id="s-ok" hidden><p><b>${esc(client.name)}</b> wants to read and change your tasks. It will return to <span class="host">${esc(new URL(redirect).host)}</span>.</p>
<fieldset><legend>What it can do</legend>
<label class="opt"><input type="radio" name="level" value="read" checked><span><b>Read only</b><span class="muted">See tasks, lists and habits.</span></span></label>
<label class="opt"><input type="radio" name="level" value="add"><span><b>Add tasks</b><span class="muted">Also add new tasks.</span></span></label>
<label class="opt"><input type="radio" name="level" value="write"><span><b>Edit tasks</b><span class="muted">Also change and complete tasks.</span></span></label>
<label class="opt"><input type="radio" name="level" value="delete"><span><b>Delete</b><span class="muted">Also move tasks to the trash.</span></span></label></fieldset>
<label class="opt"><input type="checkbox" id="cal"><span><b>Calendar</b><span class="muted">Also read and change your calendar.</span></span></label>
<p class="muted">You can change this or remove the connection in Settings, Connections.</p>
<div class="row"><button type="button" id="deny">Deny</button><button type="button" id="allow" class="primary">Allow</button></div></section>
<script nonce="${nonce}">${SCRIPT}</script></main>`;
  return page(200, "Add Momentum", body, nonce, supabaseUrl);
}
