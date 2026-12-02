# Setting up the webhook

The personal webhook runs through one Edge Function, `inbound` (ADR 0008). Everything here is free-tier (D259). 
`<project>` below is the Supabase project ref (`tfuljwzkeylzwwzppdtv`). The function's base URL is `https://<project>.supabase.co/functions/v1/inbound`.

## 1. Deploy the database and the function

1. `supabase link --project-ref <project>`, then `supabase db push` to apply the v1.4 and v1.2.1 migrations (the owner runs this; it changes the live server).
2. `supabase functions deploy inbound` (`config.toml` already sets `verify_jwt = false` for it: callers don't send Supabase tokens, and each route checks its own caller).

## 2. Keep-alive

In GitHub → Settings → Secrets and variables → Actions → **Variables**, add `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` (the same public values as `.env`). `.github/workflows/keepalive.yml` reads `server_meta` twice a week so the free project never pauses.

## Using it

Settings → Connections → **Webhook** gives a secret URL that takes `POST {"text": "buy milk tomorrow"}` (adds a task) or `POST {"command": "today"}` (runs a command; the reply is in `{"ok": true, "reply": "…"}`).

The webhook runs the same commands (D288) the CLI has:

| Command | Does |
|---|---|
| `add <text>` | adds a task, with the app's quick-add tokens (`tomorrow 5pm`, `30m`, `by fri`, `!high`, `#tag`, `~List`) |
| `today` · `week` · `overdue` · `inbox` · `waiting` · `list <name>` · `search <text>` · `trash` | numbered listings (titles only; `search` shows done tasks last) |
| `view N` | one task's details and its full id |
| `update N <tokens>` | changes the date, deadline, duration, priority, list or tags (tags are added) |
| `done N` · `reopen N` · `snooze N <when>` · `move N <list>` · `deadline N <date>` | |
| `delete N` · `delete N with subtasks` · `restore N` | moves one task to the Trash, or brings it back (with its trashed parent) |
| `habits` · `habit <name>` | today's habits, or a check-in |
| `send @friend <text>` · `focus` | |

`N` is a number from the webhook's last listing (kept for an hour) or a task's full id (`view` shows it). Delete takes one task at a time, never a list of them, and refuses a task with subtasks unless you add `with subtasks`.

The webhook is **Add only** by default: anyone holding its secret can then only add tasks (`add` and `help`). Settings → Connections can widen it. The secret goes in the `X-Webhook-Secret` header of a POST to `<base>/webhook` (kept out of request logs); `<base>/webhook/<secret>` still works for one release (SOC-21).

The server's `server_meta.schema_version` (D289) is 1 from the v1.2.1 migration on; every later migration bumps it.

## Local testing

`supabase start`, then `supabase functions serve`. `npm run test:server` runs the function in-process against the local stack.
