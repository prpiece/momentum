# Friends together: live presence, shared progress, list chat

Date: 2026-12-04. Decisions: PLAN D401 (presence), D402 (progress), D403 (chat).

## Why
Shared lists are used by small groups working on one thing together: splitting coursework, planning study,
planning a trip. The user wants this to feel like working in the same room, as Canva collaboration does: you can
see who else is in the list and what they're looking at, you can talk and act without leaving the list, and
friends can see how you're doing if you choose to show them.

## Goals
1. **Live presence.** When two or more members have the same shared list open, each sees the others' avatars in
   the list's header and a coloured ring with a name tag on the task each of them has open.
2. **Shared progress.** A friend's card can show your progress: tasks done this week, focus this week, and your
   day streak. Each group is off by default and turned on separately.
3. **List chat.** The owner of a shared list can turn on chat for it. Members talk in a panel beside the list,
   and slash commands act on the list: `/add`, `/done`, `/assign`, `/help`.

## Non-goals
- Showing presence in private lists, and in Today, Upcoming and other cross-list views.
- Live cursors, typing indicators, a separate edit-lock state, and showing presence on the phone (the phone
  joins nothing and shows nothing).
- Chat outside shared lists, direct messages, attachments, reactions, editing or deleting messages, and unread
  badges.
- Showing raw tasks, task titles or per-day history on a friend's profile.

## Anti-goals
- Presence must never be visible to someone outside the list's share. The server checks this on every join.
- A friend must never see a stat its owner did not opt into. The server drops it both when storing and when
  reading.
- A chat command must never do what its sender couldn't do in the UI. Commands go through the same store actions
  and the same edit guard (H11).
- Nothing personal goes through analytics (D400).

## Approaches
- **Presence.** Considered:
  - (a) Supabase Realtime presence on a private channel per list. **Picked:** no database writes, and members
    drop off the moment they disconnect.
  - (b) A `list_presence` table with heartbeats. Rejected: it writes once a minute per viewer, and Realtime
    sends DELETE events to every user (SYNC-15).
- **Progress.** Considered:
  - (a) Compute stats in SQL from `sync_rows`. Rejected: it duplicates `domain/stats.ts` in SQL and has to read
    raw task JSON.
  - (b) The app publishes the opted-in totals, which it already computes with the domain selectors.
    **Picked:** the server stores only groups listed in `profiles.share_stats` and returns them only to
    accepted friends.
- **Chat commands.** Considered:
  - (a) Run commands on the server through the agent tools in `_shared/agentTools.ts`. Rejected: it needs a
    grant per member and duplicates permissions.
  - (b) Run commands on the sender's own app. **Picked:** members already hold the shared list's tasks
    locally, so a command runs through the quick-add parser and store actions, the edit guard applies, sync
    carries the change, and the chat records a one-line outcome.

## Design

### Presence (D401)
- **Channel.** Topic `list:<listId>`, created with `private: true`. Policies on `realtime.messages` (presence and
  broadcast, for both send and receive) call `list_channel_ok(listId)`. It is true only when the caller can
  reach the list (`container_owner`), the list is shared (`is_shared`), and the caller holds at least viewer
  (`can_access`).
- **Client.** `stores/listPresence.ts` holds `{ listId, peers: Record<accountId, { taskId: string | null }> }`.
  - `TaskView` joins the channel while a shared list is open, tracks `{ taskId }` (the drawer's task when it
    belongs to this list, otherwise null) and leaves on unmount.
  - Peers are mapped to people through `useListPeople`. Unknown ids are dropped.
- **UI.**
  - `ListPresence` (avatars, at most 4 then "+n", each with its colour ring) sits in the `PageHead` next to the
    filter.
  - `TaskRow` gets a 1.5px ring in the peer's colour and a small name tag at the row's right edge.
  - Colours come from the `l-*` list palette, picked per account id with a stable hash (`domain/presence.ts`,
    with a test).

### Progress (D402)
- **Server.**
  - `profiles.share_stats text[]`, default `{}`, with values limited to `tasks`, `focus` and `streak`.
  - A `shared_stats(account_id pk, data jsonb, updated_at)` table that no role reads directly.
  - `publish_stats(p_data)` validates the shape and stores only the keys in `share_stats`.
  - `friend_stats(p_friend)` returns `data` filtered to `share_stats` (so a later opt-out hides a group at
    once) and `updated_at`, for accepted friends only (`is_friend`). It returns null otherwise.
- **Domain.** `domain/sharedStats.ts`:
  - `progressSnapshot(tasks, sessions, today, ws)` returns `{ tasks: { week }, focus: { weekMin }, streak:
    { current, best } }`, reusing `completedPerDay`, `focusPerDay`, `dayStreaks` and `periodRanges`.
  - `pickShared(snapshot, groups)` keeps the chosen groups.
  - A parser validates what `friend_stats` returns.
- **Client.** `stores/sharedStats.ts` publishes from the main window on sign-in, every 10 minutes and when the
  choice changes, and only when the payload changed.
- **UI.**
  - Friends gets a "Share my progress" row with three checkboxes, below "Show friends when I'm online". The
    choice is stored in `profiles.share_stats`, like `share_presence`.
  - A friend's card gets a "Progress" button that opens a small popover with the groups they share, or "Not
    shared".

### Chat (D403)
- **Server.**
  - `list_chats(owner_id, list_id)`: a row means chat is on. `set_list_chat(p_list, p_on)` is owner only.
  - `list_messages(id, owner_id, list_id, author_id, body 1..2000, kind text|command, created_at)`.
  - `list_chat(p_list)` returns `{ on, messages }` (the latest 200, blocked authors hidden) to anyone with viewer
    access.
  - `post_list_message(p_list, p_body, p_kind)`: chat must be on; text needs viewer access and command needs
    editor access; rate limited with `hit_rate`.
  - A nightly purge removes messages older than 180 days and those of lists that no longer exist.
- **Live.** After posting or toggling chat, the client sends a `chat` broadcast on the presence channel (no
  payload), and receivers refetch.
- **Commands** (`domain/chatCommand.ts`, pure, with tests):
  - `parseChatCommand(text)` returns one of `{ kind: "text" }`, `{ kind: "add", text }`,
    `{ kind: "done", query }`, `{ kind: "assign", query, who }` or `{ kind: "help" }`.
  - `/done` and `/assign` resolve the task with `matchTasks` over the list's open tasks.
  - `/assign` resolves people with `findAssignee`.
  - `features/chat/runCommand.ts` runs them through `createFromText`, the store's complete action and
    `updateTask({ assigneeId })`, then posts `kind: command` with the outcome ("added “essay” · Fri").
  - A failed command shows a toast and posts nothing.
- **UI.**
  - A Chat button (MessageSquare icon) in the list's toolbar when chat is on opens `ChatPanel`, a right-side
    floating panel: messages with avatar, handle and time, command lines in `text-fg-2`, and a composer with a
    `/` hint.
  - The owner's toggle lives in List settings (`ListDialog`), shown only for a shared list.

### Shared work
- `site/privacy.html` gets one line per feature (list channel, published stats, chat messages).
- `FEATURES` gets three entries.
- PLAN records D401 to D403.
- Release notes come with the next version, not with this change.

## Left to the builder
Exact copy, avatar sizes within the tokens, and panel width (`--drawer` if one exists, otherwise 360px).
