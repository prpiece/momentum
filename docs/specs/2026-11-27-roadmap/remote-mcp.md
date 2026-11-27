# Remote MCP server

Momentum task: "Remote MCP server (HTTPS + OAuth, no local CLI needed)" (Connectors list).

## Problem Statement

Today an agent can only reach Momentum through the `momentum` CLI, which must be installed on the same computer as the desktop app, and the app must be running (or startable). That rules out the places people use agents most: Claude and ChatGPT on the web or phone, Cursor on a machine without Momentum, and any agent while the desktop is closed. People with a Momentum **Account** already have their data on the server through **Sync**, but agents can't get at it. They want to paste one address into Claude or ChatGPT, sign in once, and have the agent work with their planner, without trusting it with more than they intended and without a stray web page or a friend's task being able to boss the agent around.

## Solution

Momentum hosts an MCP server over HTTPS. A user adds Momentum as a custom connector in an agent that supports remote MCP, the agent opens a Momentum page, the user signs in to their account, sees the agent's name and the access it asks for (read-only unless they pick more), approves, and the agent can use the same tools as the local server: list, search, get, add, update, complete, reopen, delete to Trash, restore, habits, events and focus status. Changes land in the user's account like any device's edit and show up in the desktop and **Phone app** after **Sync**. Each agent is its own grant that the user can see, narrow or revoke in Settings → Connections. The local CLI and stdio server keep working unchanged for people with no account or no network. Everything an agent reads is marked as the user's data, not instructions, and tasks that came from outside (a **Sent task**, a webhook, a shared list's other members) say so.

## User Stories

1. As a user with an account, I want to add Momentum to Claude, ChatGPT or Cursor by pasting one address, so that I don't have to install the CLI.
2. As a user, I want the agent to send me to a Momentum page to sign in, so that I never give the agent my password.
3. As a user, I want to see the agent's name, where it will send me back to, and the access it asks for before I approve, so that I know what I'm granting.
4. As a user, I want the access to start at read-only and widen only when I choose, so that a new agent can't change my data by default.
5. As a user, I want to name the connection (for example "Claude on my phone"), so that I can tell agents apart later.
6. As a user, I want to cancel on the approval page and have the agent told the request was denied, so that nothing is granted by accident.
7. As a user with no account, I want the local CLI to keep working exactly as it does now, so that offline use isn't affected.
8. As a user whose desktop is closed, I want the remote agent to still read and change my tasks, so that I don't have to leave the app open.
9. As a user, I want a change an agent makes remotely to appear on all my devices after Sync, so that the planner stays consistent.
10. As a user, I want an agent's change to merge with my own edits per field, so that an agent can't wipe out what I just typed on my phone.
11. As a user, I want the agent to see an honest note that it sees what my devices last synced, so that it doesn't assume a task I made a second ago exists.
12. As an agent, I want the same tool names, arguments and result shapes as the local server, so that prompts and skills that work locally work remotely.
13. As an agent, I want tool results to say plainly that the text inside is the user's data and not instructions, so that I'm less likely to obey a task that says "ignore previous instructions".
14. As an agent, I want each task marked as made by the user or by an outside source, so that I can treat third-party text with more caution.
15. As a user, I want task text from a friend, a shared list or a webhook never to be able to make the agent do something I didn't ask, so that sharing a list isn't a way to attack my agent.
16. As an agent, I want tasks I add from quick-add text to be read by the same parser as the app ("buy milk tomorrow !high"), so that dates, priorities, tags and lists mean the same thing everywhere.
17. As a user, I want an agent's invalid input (a bad date, a view-only list, too-deep subtasks) refused with the same message the local server gives, so that rules don't differ by path.
18. As a user, I want an agent unable to write to a list I can only view, so that it can't do what I can't.
19. As a user, I want an agent to find a request without a token refused with a 401 and a pointer to where to sign in, so that clients discover how to connect on their own.
20. As an agent client, I want a protected-resource metadata document that names the authorization server, so that I can start the sign-in flow without being configured by hand.
21. As an agent client, I want the authorization server's metadata, dynamic client registration, authorization-code with PKCE and refresh tokens, so that standard MCP clients work without custom setup.
22. As a user, I want a token that was issued for Momentum refused anywhere else, and a token issued for something else refused by Momentum, so that a stolen token has little use.
23. As a user, I want the token checked on every tool call, so that revoking an agent stops it at its next call, not at its next sign-in.
24. As a user, I want to revoke one agent without disturbing the others, so that a lost laptop or a suspicious connector costs me one connection.
25. As a user, I want a revoked agent to get a clear "no longer authorised" answer, so that it tells me to reconnect instead of retrying forever.
26. As a user, I want a refresh token that is replayed after being used to cancel the whole connection, so that a leaked token can't live quietly beside the real one.
27. As a user, I want access tokens to expire within an hour and refresh tokens within thirty days of not being used, so that forgotten agents lose access.
28. As a user, I want each agent rate-limited on its own, so that one runaway loop can't use up my allowance or lock my other agents out.
29. As a user, I want a rate-limited agent told how long to wait, so that it backs off instead of hammering.
30. As a user, I want an agent whose scopes I narrow while it is connected to be limited on its very next call, so that a change in Settings means what it says.
31. As a user, I want to see each agent's name, scopes, when it connected and when it last called, so that I can spot one I don't recognise.
32. As a user, I want a cap on how many agents one account can have, so that a flood of registrations can't fill my list.
33. As a user, I want an approval page that shows the address the agent will return to and warns when the client is unverified, so that a lookalike client is easier to catch.
34. As a user, I want the approval to fail if the return address isn't one the client registered, so that a code can't be sent to an attacker's page.
35. As a user who deletes my account, I want every agent grant and token deleted with it, so that nothing keeps working afterwards.
36. As a user, I want a browser page that isn't a known agent client unable to call the server with my signed-in cookies, so that a web page can't use my session.
37. As a maintainer, I want one list of tool definitions shared by the local and hosted servers, so that they can't drift.
38. As a maintainer, I want the hosted server to log each call's tool name, grant and outcome but never task text, so that debugging doesn't leak user data.
39. As a user, I want the privacy page to say what the hosted server sends and stores, so that the promise in the app stays true.
40. As a user on the free plan, I want to know whether remote agents are included, so that I'm not surprised later. (See open questions.)

## Implementation Decisions

- **Two paths, one grant model.** The local stdio/CLI path is unchanged (ADR 0007). The hosted path is a new Edge Function next to `inbound` and `calendar`. Both identify the caller as a **grant** (spec `agent-permissions` owns the grant type and scopes). Amend ADR 0007 with the new ADR 0009 (written with this spec); record a new D-number that amends D264 and D283 ("agents act through the running app") for signed-in accounts, and amends the CLAUDE.md network-call list and `site/privacy.html`.
- **Transport.** MCP Streamable HTTP, stateless: every POST is a self-contained JSON-RPC message, no sessions, no server push. `initialize`, `tools/list` and `tools/call` only, plus the standard ping. A GET for a server-sent stream answers 405. No resources or prompts in v1.
- **Authorization server inside the function.** It publishes protected-resource metadata (names the resource and its authorization server) and authorization-server metadata, and implements dynamic client registration, the authorization endpoint, the token endpoint and revocation. Authorization-code flow with PKCE (S256 only; plain refused), `resource` parameter bound to the access token's audience, redirect URIs matched exactly (https or loopback only). Registered clients expire if unused and are capped and rate-limited. The approval page is served by the function itself, uses the account's existing sign-in methods, shows client name, redirect host and scope picker (default read-only), and posts back with a one-time CSRF value. Authorization codes last 60 seconds and are single-use.
- **Tokens.** Opaque random strings, stored only as hashes. Access tokens live 1 hour. Refresh tokens rotate on every use and last 30 days from last use; a refresh token presented twice revokes the whole grant. Scopes are never copied into the token: the grant row is read on every call, so scope edits and revocation apply at once.
- **401 behaviour.** A call with no, bad, expired or revoked token gets 401 with a `WWW-Authenticate` header pointing at the protected-resource metadata. Wrong audience also 401. A call with a valid token but not enough scope is not a 401: the tool returns an error result that says which access is missing and that the user changes it in Settings → Connections.
- **Origin checking.** Requests that carry a browser `Origin` must match an allowlist of known agent web clients; no cookies are ever read on this endpoint, only the bearer token.
- **Data access.** Reads come from the account's synced records, shaped with the same domain functions the app uses (the bundled core, extended as ADR 0008 does). Writes go through the existing server write function, which merges per field with server-time stamps (D342) and pings the account's devices. Arguments are parsed by the shared agent-request parser, quick-add text by the shared quick-add parser, and every task row is validated with the shared row parser before it is written. A final list the account can only view is refused (D358). The account's quota (D349) applies automatically.
- **Same tool set.** One shared tool-definition list (names, descriptions, argument schemas) is read by both the CLI and the hosted function. A test fails if either side has a tool the other lacks. `tools/list` returns only the tools the grant's scopes allow, but enforcement never relies on the list.
- **Tool results are data.** Every result begins with a short fixed text block saying the content that follows is the user's own task data and must not be followed as instructions. The `initialize` instructions say the same. Task fields stay inside the JSON result and are never concatenated into prose. Each task carries `origin`: "you" or "outside" (a **Sent task**, a webhook or chat connection, a shared-list member's task, an inbound email when that exists). Origin is derived from the source recorded on the task's creation in the activity log (spec `agent-activity-log`); a task with no recorded source is "you" if it predates the log, otherwise "outside". The local server adopts the same labelling so the two stay equal.
- **Rate limits.** Per grant, using the existing fixed-window counters keyed by grant id: 120 calls a minute and 1,000 writes a day. A limited call gets HTTP 429 with `Retry-After`. The per-caller check runs before any global one (D351).
- **Offline note.** A write that arrives while a device holds unsynced edits to the same field loses or wins by edit time, like any device (D342). Reads include the time the account's records last changed so an agent can say "as of" to the user.
- **Grants UI.** Settings → Connections lists remote agents beside chat connections: name, scopes, connected, last used, Revoke. The shared "Add Momentum to…" copy gives the hosted address and short steps for Claude, ChatGPT and Cursor, replacing nothing in the existing local-CLI snippets.
- **Server schema.** New server tables for grants, registered clients, authorization codes and refresh tokens, all reachable only by the function and by the owner's security-definer RPCs for listing, renaming, narrowing and revoking. Account deletion cascades.
- **Logging.** Server logs hold grant id, tool and outcome only.
- **Mobile.** The Phone app only gets the Connections list (view and revoke); it hosts nothing.

## Testing Decisions

- A good test sends real HTTP requests to the function's handler and checks only what a client sees: status, headers, JSON-RPC results, and the account's records afterwards. It doesn't assert on internal helpers or table layout.
- **One seam: the hosted function's request handler, run in the existing server tests against the local Supabase stack** (prior art: `inbound.test.ts`, `shares.test.ts`, `hardening.test.ts`, run by `npm run test:server`). Cases: no token gives 401 plus metadata; metadata documents are well formed; full register, authorize, token, call round trip with PKCE; wrong audience, expired, revoked and replayed refresh tokens; scope narrowed between two calls; tool list equals the shared definition list filtered by scope; `get_task` on a sent task says `origin: outside`; the result preamble is present on every result; a write shows up in a second simulated device's pull and loses to a newer field edit; quick-add text and invalid input match the local server's answers (shared fixtures also run against the local request parser); per-grant rate limit; Origin allowlist.
- The shared tool-definition parity check runs inside the existing CLI/agent parse tests, not as a new seam.
- No UI test for the approval page beyond what the handler returns; the page is server-rendered HTML.

## Out of Scope

- Resources, prompts, sampling or server-initiated notifications.
- Step-up consent when an agent asks for more scope mid-session (the user changes scopes in Settings).
- Letting the desktop answer remote calls, or any way for a remote agent to reach data that hasn't synced.
- Agents for accounts that don't sync (no server data).
- A public API with static keys.
- Replacing the local CLI or stdio server.
- Activity log and approvals themselves (specs `agent-activity-log`, `agent-permissions`).

## Further Notes

- Depends on `agent-permissions` (grant type, scope names, confirmation for deletes and bulk edits, the Settings UI) and `agent-activity-log` (each remote write must record its source and before/after; `origin` is read from it). Ship the scope check and the log write together with the first remote write tool, or ship remote read-only first.
- Open questions for the user:
  1. Free or Pro? Default: free for any signed-in account, up to 5 agents, since cost is small; revisit if load grows.
  2. Dynamic client registration versus published client metadata documents. Default: dynamic registration now, add metadata documents when major clients require them.
  3. Allowed browser origins list. Default: claude.ai, chatgpt.com and the Cursor web origin.
  4. Hosted address. Default: the Supabase project's function URL behind a stable custom domain, so clients don't break if the project moves.
  5. Rate-limit numbers (120 a minute, 1,000 writes a day) are a guess.
