# Agent permissions

Momentum task: "Agent permissions: per-connector scopes" (Connectors list).

## Problem Statement

Every agent that connects today gets everything the local server can do. The CLI and stdio server share one token, so a read-only assistant and a trusted automation look the same, and the only way to cut one off is to cut all of them. Chat **Connections** have just two levels (add-only or full), and the hosted server (spec `remote-mcp`) would add agents the user has never seen. An over-trusted agent can be tricked by text in a task into deleting or rewriting things (the "confused deputy" problem), and nothing makes a bulk change stop and ask. People want to say "this agent may read, that one may add tasks, only this one may delete", change it later, and have the change apply immediately.

## Solution

In Settings → Connections the user sees every agent and connection as its own entry with its own scopes: **Read only** (the default for a new agent), **Add tasks**, **Edit tasks**, **Calendar** and **Delete**. Each local agent gets its own token, so any one can be revoked without touching the others. Scopes are checked on every call, in the local app, on the hosted server and in chat bots, so narrowing one takes effect on the agent's next call. Deleting, and any change that touches many tasks at once, stops and asks the user to approve it in Momentum first, even for an agent that holds the Delete scope (this can be turned off per agent for deletes only).

## User Stories

1. As a user, I want a new agent to start read-only, so that connecting something never lets it change my data until I say so.
2. As a user, I want to pick scopes from a short list in plain words, so that I don't need to understand tokens.
3. As a user, I want "Edit tasks" to include reading and adding, and "Delete" to include editing, so that the choices can't contradict each other.
4. As a user, I want Calendar to be a separate choice, so that an agent that tidies tasks can't read my events.
5. As a user, I want to rename and re-scope an agent at any time, so that I can adjust trust as I learn what it does.
6. As a user, I want a scope change to apply to the agent's next call even if it is mid-conversation, so that "I turned it off" is true.
7. As a user, I want a call outside the agent's scope to fail with a message that names the missing access and where to change it, so that the agent can tell me what to do.
8. As an agent, I want only the tools my scopes allow to appear in the tool list, so that I don't offer actions that will be refused.
9. As a user, I want each local agent to have its own token, so that revoking one doesn't break the rest.
10. As a user, I want a new local agent's token shown once with copy-ready setup lines, so that I can configure the agent without the token living in a file I forget about.
11. As a user, I want to revoke an agent and see it refused on its next call, so that I can cut off a suspicious one at once.
12. As a user of the existing CLI, I want the token file I already use to keep working as "This computer's CLI" with the access it has today, so that my setup doesn't break on update.
13. As a user, I want that existing entry's scopes to be editable like any other, so that I can narrow it.
14. As a user, I want to see when each agent last called and what it last did, so that I notice one I didn't expect.
15. As a user, I want delete requests to stop and ask me in the app, so that a tricked agent can't empty my lists.
16. As a user, I want a change that would touch more than five tasks (delete with subtasks, "all occurrences" of a series) to ask first, so that a bulk mistake needs my yes.
17. As a user, I want the approval to say exactly what will happen ("Delete 'Plan trip' and its 7 subtasks"), so that I know what I'm approving.
18. As a user, I want an approval to work once, for that exact request, and to expire after ten minutes, so that a later or altered call can't reuse it.
19. As a user, I want to approve or reject from my desktop or phone, so that I'm not stuck at one device.
20. As an agent, I want a pending-approval answer that says the user was asked and to retry the same call, so that I wait instead of failing.
21. As a user, I want to turn off the delete confirmation for one trusted agent, but never the bulk confirmation, so that automation can work without unbounded risk.
22. As a user, I want a rejected request to tell the agent it was declined, so that it doesn't retry in a loop.
23. As a user, I want an agent that holds Delete to still be unable to purge the Trash, so that mistakes stay recoverable.
24. As a user, I want an agent refused on a list I can only view, whatever its scopes, so that scopes never grant more than I have.
25. As a user, I want chat bots and the webhook to use the same scopes, so that I learn one model.
26. As a user, I want my existing "add only" connections to become "Add tasks", and "full" ones to keep their current ability, so that nothing stops working or widens on update.
27. As a user, I want new chat connections to start as "Add tasks" and the webhook to stay add-only, so that quick capture still works with no setup.
28. As a user, I want every refused call recorded in the agent's entry, so that I can see an agent testing its limits.
29. As a user, I want deleting my account to remove all agent entries, so that nothing is left behind.
30. As an agent, I want a clear difference between "not allowed", "waiting for approval" and "rate limited", so that I respond correctly to each.
31. As a user, I want the same list of agents on every device I'm signed in to for remote and chat agents, and a per-computer list for local agents, so that I understand where each one lives.
32. As a user without an account, I want local agents and scopes to work fully offline, so that permissions aren't an account feature.
33. As a maintainer, I want one function that decides allow, deny or ask for every path, so that local, hosted and bot enforcement can't disagree.

## Implementation Decisions

- **Scopes.** A small set: `read`, `add`, `write`, `calendar`, `delete`. `write` implies `add` and `read`; `delete` implies `write`; `add` implies `read`; `calendar` stands alone and is the only way to see or change events. Stored as a normalised set. Presets shown in the UI: Read only, Add tasks, Edit tasks, plus the Calendar and Delete toggles. Habits follow the task scopes (read: list habits and focus status; write: check-ins). Type shape:

  ```ts
  type AgentScope = "read" | "add" | "write" | "calendar" | "delete";
  type Decision = { kind: "allow" } | { kind: "deny"; missing: AgentScope } | { kind: "ask"; summary: string };
  ```

- **One decision function.** A pure function in the domain layer maps an agent request (the existing parsed request union) plus the grant's scopes, its "ask before delete" flag, and a count of records the request would touch to a `Decision`. It also owns the tool-to-scope table and the filtered tool list. The local app, the hosted function (through the bundled core, as ADR 0008) and the chat bot all call it; none re-implements the table.
- **Bulk rule.** A request that would change more than five tasks asks, whatever the scopes: delete with subtasks, scope `all` or `following` on a series, completing a series. Deletes ask unless the grant has "ask before delete" off. The rule never lets a call exceed its scope; it only adds a human step.
- **Grants.** A grant has an id, name, kind (local, remote, chat, webhook), scopes, the delete-confirmation flag, created, last used and revoked times. Remote and chat grants live on the server and sync everywhere through owner-only RPCs; local grants live on the computer (they are tokens for that machine) and are checked by the main window on every request. The localhost server holds the hashes of valid local tokens, authenticates each request to a grant id, and passes that id with the request; revoking removes the hash.
- **One agent, one token.** Settings → Connections gets "Add an agent on this computer": name, scope picker (default Read only), then the token once plus the setup snippets (the CLI and MCP server read the token from an environment variable first, then the existing file). The existing file token becomes the grant "This computer's CLI" and keeps today's capability (read, write, delete with confirmation) so updates break nothing. New grants are read-only.
- **Enforce on every call.** The hosted server reads the grant row on each call; the local main window reads its store on each request; chat bots read the link row on each command. Nothing caches scopes in a token or a session. Tool lists are filtered but never trusted.
- **Approvals.** When the decision is `ask`, the call returns a "waiting for approval" result carrying an approval id and the summary, and the app shows an approval prompt (a dialog on the main window, a card in the Phone app). Approval is single-use, bound to the exact operation and arguments, and expires in ten minutes. The agent retries the same call and it then runs. Locally approvals are held in memory by the main window; remote and chat approvals are a small server table, delivered to devices with the existing wake-up pings. Rejection returns "declined" and is remembered for the same request so a retry loop doesn't re-prompt.
- **Chat and webhook migration.** The current `add`/`full` permission becomes scopes: `add` becomes `add`; `full` becomes `read`, `write`, `delete` with delete confirmation on, matching today's D287 rules. New chat links start at `add`. The existing permission picker becomes the same scope picker.
- **Amendments.** Amends D264 and D283 (one shared token becomes per-agent tokens), D288 (the add/full permission becomes scopes) and D287 (agents still delete one task at a time by full id, but a delete now also asks; the Trash stays, and agents still can't purge it). Record a new D-number.
- **Logging.** Every call, allowed or denied, updates the grant's last-used time; denials and approvals are noted for the activity log (spec `agent-activity-log` records the changes themselves).
- **Settings UI.** Entries show name, kind, scopes, last used, Revoke; the scope picker uses the existing control classes and a keyboard path. Copy avoids "token" and "scope" where a plain word works, per the glossary's **Connection** entry.

## Testing Decisions

- A good test gives the decision function a grant and a request and checks the outcome (allow, deny with the missing scope, ask with a summary), or checks the tool list, without knowing how the table is stored.
- **One seam: the pure decision module in the domain layer, with its test beside it** (prior art: `agentOps.test.ts`, `agentParse.test.ts`, the parse-then-decide pattern). Cases: each tool against each preset; implication rules; Calendar isolation; the bulk threshold at five and six; delete with and without the confirmation flag; series scope; view-only list not a scope matter; the filtered tool list; legacy `add`/`full` migration mapping.
- Enforcement-on-every-call and the pending-approval round trip are checked once through the hosted function's handler in the existing server tests (prior art: `inbound.test.ts`), because that seam is already in `remote-mcp`. No separate UI test beyond the Settings component rendering a grant.

## Out of Scope

- Per-list or per-folder scopes, time-limited grants, or schedules.
- Letting an agent ask for more scope mid-session.
- Org or team policies.
- Habit-specific or focus-specific scopes.
- Undo of an agent's changes (spec `agent-activity-log`).
- The OAuth flow and tokens for the hosted server (spec `remote-mcp`).

## Further Notes

- `remote-mcp` consumes the grant type, the decision function and the approval prompt; its approval page uses this scope picker. `agent-activity-log` records the source of each change from the grant.
- Open questions for the user:
  1. Do new chat connections start at "Add tasks" (default here, so capture still works) or read-only like agents?
  2. Should the existing CLI token keep write and delete (default here, to avoid breaking users) or drop to read-only with a one-time notice?
  3. Is five tasks the right bulk threshold?
  4. Should "read" include the calendar? Default here: no, Calendar is separate.
  5. Should the approval prompt also reach chat (reply "yes" to approve)? Default: no, approve in the app only.
