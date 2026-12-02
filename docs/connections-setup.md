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

### Tool calls

The commands above are thin wrappers over the agent tools, the same ones the hosted MCP server runs (D372, D394). `POST {"tool": "<name>", "args": {…}}` runs one and returns `{"ok": true, "result": …}`; `{"tool": "tools"}` lists the ones this webhook's access allows. Tools: `list_tasks`, `search_tasks`, `get_task`, `add_task`, `update_task` (notes, date, time, deadline, duration, priority, list, tags, repeat, reminders, checklist), `complete_task`, `reopen_task`, `delete_task`, `restore_task`, `list_trash`, `list_habits`, `check_in_habit`, `list_lists`, `list_tags`, `list_events`, `list_plan_blocks`, `list_doesnt_fit`, `focus_status`; and, beyond tasks, `create_list`, `update_list`, `delete_list`, `create_folder`, `rename_folder`, `delete_folder`, `update_tag`, `delete_tag`, `create_habit`, `update_habit`, `log_habit`, `create_event`, `update_event`, `delete_event` (events need the calendar scope, and deleting one the delete scope too). `start_focus`, `stop_focus` and `run_auto_plan` work only through an agent on a computer running the app: the hosted server and the webhook answer that they run on a device. Deleting a list, folder, tag or event asks for approval like deleting a task. A tool outside the webhook's scopes returns 403; a delete asks for approval in the app first (when "confirm deletes" is on), and the same call runs once it is approved. Errors come back as `{"error": "…"}` with status 400.

```sh
curl -X POST "<base>/webhook" -H "X-Webhook-Secret: <secret>" -H "content-type: application/json"   -d '{"tool": "update_task", "args": {"id": "<task id>", "description": "call after lunch", "deadline": "2026-12-24", "repeat": "FREQ=WEEKLY", "date": "2026-12-07"}}'
```

The webhook is **Add only** by default: anyone holding its secret can then only add tasks (`add` and `help`). Settings → Connections can widen it. The secret goes in the `X-Webhook-Secret` header of a POST to `<base>/webhook` (kept out of request logs); `<base>/webhook/<secret>` still works for one release (SOC-21).

The server's `server_meta.schema_version` (D289) is 1 from the v1.2.1 migration on; every later migration bumps it.

## Local testing

`supabase start`, then `supabase functions serve`. `npm run test:server` runs the function in-process against the local stack.
