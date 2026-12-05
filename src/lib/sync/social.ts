/*
 * The server calls behind friends, shares, sent tasks, Focus together, check-in buddies and
 * Connections (v1.4). Shared by desktop and the phone. Every reply is checked here (the boundary);
 * the stores and screens trust these types.
 */
import { parseFriendProgress, statGroups, type FriendProgress, type Progress, type StatGroup } from "../../domain/sharedStats";
import { normaliseScopes, type AgentScope } from "../../domain/agentPermissions";
import { isLocalDate } from "../../domain/dates";
import { isInviteCode } from "../../domain/invite";
import { failureText, isMissingFunction, SERVER_UPDATE_MESSAGE } from "../../domain/serverStatus";
import type { Role } from "../../domain/shareAccess";

export type { Role };
import { markServerBehind } from "./serverVersion";
import { projectUrl, supabase } from "./supabase";

export type Profile = { id: string; handle: string; displayName: string | null; avatar: string | null };
export type Friend = Profile & { status: "pending" | "accepted"; incoming: boolean; since: string };
export type ShareKind = "folder" | "list";
export type Share = { shareId: string; ownerId: string; kind: ShareKind; containerId: string; name: string | null; role: Role; status: "invited" | "active"; members: number };
export type Member = Profile & { role: Role; status: "invited" | "active"; joinedAt: string };
export type SentPayload = { title: string; description?: string; checklist?: string; subtasks?: { title: string }[]; priority?: number; due_date?: string | null };
export type IncomingTask = { id: string; sender: Profile; payload: SentPayload; createdAt: string };
export type OutgoingTask = { id: string; recipientId: string; handle: string | null; title: string; status: "pending" | "accepted" | "declined"; createdAt: string };
export type BuddyHabit = { owner: Profile; habitId: string; name: string; today: number; canNudge: boolean };
export type MyBuddy = { habitId: string; buddyId: string; handle: string | null; nudges: boolean };
export type ChatMessage = Profile & { messageId: string; body: string; kind: "text" | "command"; createdAt: string; mine: boolean };
/** A shared list's chat (D403): whether it's on, whether you own the list, and the latest messages, oldest first. */
export type ListChat = { on: boolean; owner: boolean; messages: ChatMessage[] };
export type TaskComment = Profile & { commentId: string; body: string; createdAt: string; editedAt: string | null; mine: boolean };
/** What a connection may do (D370, D379). */
export type Access = { scopes: AgentScope[]; confirmDelete: boolean };
/** An agent signed in to the hosted MCP server (D372). */
export type RemoteAgent = { id: string; name: string; clientName: string; scopes: AgentScope[]; confirmDelete: boolean; createdAt: string; lastUsedAt: string | null };
/** A remote agent's or the webhook's request waiting for the user (D379). */
export type Approval = { id: string; source: "remote" | "webhook"; name: string; summary: string; createdAt: string; expiresAt: string };
export type MyInvite = { code: string; kind: "friend" | "share"; shareId: string | null; shareName: string | null; role: "editor" | "viewer" | null; maxUses: number | null; uses: number; expiresAt: string };
export type InviteInfo = { kind: "friend" | "share"; creator: Profile; shareName: string | null; role: "editor" | "viewer" | null; expiresAt: string };

// ---------- boundary checks ----------

type Raw = Record<string, unknown>;
const rec = (v: unknown): v is Raw => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === "string" ? v : null);
const rows = (v: unknown): Raw[] => (Array.isArray(v) ? v.filter(rec) : []);
const oneOf = <T extends string>(v: unknown, all: readonly T[]): v is T => typeof v === "string" && (all as readonly string[]).includes(v);

/** Only a safe raster image data URL may reach an `<img src>`; anything else (SVG or an old server's short value) is no picture. */
const avatarUrl = (v: unknown): string | null => (typeof v === "string" && /^data:image\/(?:png|jpeg|webp|gif);base64,/i.test(v) ? v : null);
const profile = (r: Raw, id = "id"): Profile | null => {
  const pid = str(r[id]);
  return pid ? { id: pid, handle: str(r.handle) ?? "", displayName: str(r.display_name), avatar: avatarUrl(r.avatar) } : null;
};
const all = <T>(v: unknown, f: (r: Raw) => T | null): T[] => rows(v).map(f).filter((x): x is T => x !== null);

function payload(v: unknown): SentPayload | null {
  if (!rec(v) || typeof v.title !== "string") return null;
  return {
    title: v.title,
    ...(typeof v.description === "string" ? { description: v.description } : {}),
    ...(typeof v.checklist === "string" ? { checklist: v.checklist } : {}),
    ...(Array.isArray(v.subtasks) ? { subtasks: v.subtasks.filter(rec).filter((s) => typeof s.title === "string").map((s) => ({ title: s.title as string })) } : {}),
    ...(typeof v.priority === "number" ? { priority: v.priority } : {}),
    ...(isLocalDate(v.due_date) ? { due_date: v.due_date } : {}),
  };
}

/** Server error codes (raised by the functions) as sentences for a toast. */
const MESSAGES: Record<string, string> = {
  no_such_account: "No one has that handle.",
  declined_recently: "They declined recently. You can ask again in a week.",
  too_many_requests: "That's 20 requests today. Try again tomorrow.",
  too_many_friends: "Friend lists hold up to 200 people.",
  invite_invalid: "This invite has expired or was revoked.",
  too_many_members: "This share is full.",
  owner_only: "Only the owner can do that.",
  transfer_first: "Hand the share to someone else before leaving.",
  not_friends: "You can only do that with friends.",
  already_nudged: "You've nudged them today already.",
  nudges_off: "They've turned nudges off for this habit.",
  too_many_invites: "That's a lot of links today. Try again tomorrow.",
  too_many_sent: "You've sent a lot of tasks today. Try again tomorrow.",
  too_many_reports: "That's a lot of reports. Try again later.",
  no_such_task: "That task isn't shared with you any more.",
  too_many_comments: "That's a lot of comments. Try again later.",
  no_such_list: "That list isn't shared with you any more.",
  chat_off: "Chat is off for this list.",
  too_many_messages: "That's a lot of messages. Try again later.",
  bad_value: "That change has a value the app can't use.",
  bad_subtask: "One of the subtasks has a title or note the server can't take.",
  bad_checklist: "A checklist can hold up to 100 items.",
  too_many_subtasks: "A task can be sent with up to 50 subtasks.",
  bad_due_date: "That due date isn't one the server can take.",
  no_such_approval: "That request expired or was already answered.",
  not_narrower: "A connected agent can only be given less access here. To give it more, connect it again.",
  no_such_agent: "That agent isn't connected any more.",
};
/** What each server call does, for "Couldn't …" toasts (D289). */
const WHAT: Record<string, string> = {
  my_friends: "load your friends", request_friend: "send the friend request", respond_friend: "answer the friend request", remove_friend: "remove the friend",
  block_account: "block that account", find_profile: "look up that handle", create_friend_invite: "make an invite link", create_share_invite: "make a share link",
  revoke_invite: "revoke the invite", invite_info: "read that invite", redeem_invite: "open that invite", my_shares: "load your shares", share_people: "load the people in this share",
  create_share: "start sharing", invite_to_share: "invite them to the share", set_member_role: "change their role", respond_share: "answer the share invitation",
  remove_member: "remove them from the share", delete_share: "stop sharing", transfer_share: "hand over the share", audience: "check who would see this",
  incoming_tasks: "load tasks sent to you", outgoing_tasks: "load tasks you sent", respond_sent_task: "answer the sent task", set_focus: "share your focus session",
  buddy_habits: "load your buddies' habits", my_buddies: "load your check-in buddies", set_buddies: "save your check-in buddies", nudge: "send the nudge",
    has_webhook: "check your webhook", my_invites: "load your invite links", my_blocks: "load the people you blocked", unblock_account: "unblock them",
  task_comments: "load the comments", add_task_comment: "post the comment", edit_task_comment: "save the comment", delete_task_comment: "delete the comment",
  webhook_permission: "check your webhook", set_webhook_permission: "change what the webhook can do", buddy_decline: "leave as a check-in buddy", create_webhook: "make a webhook", delete_webhook: "delete the webhook",
  webhook_access: "check your webhook", set_webhook_scopes: "change what the webhook can do",
  list_chat: "load the chat", set_list_chat: "change the chat", post_list_message: "send the message",
  publish_stats: "share your progress", friend_stats: "load their progress",
  my_agents: "load your agents", rename_agent: "rename the agent", narrow_agent: "change what the agent can do", revoke_agent: "disconnect the agent", answer_approval: "answer the request",
};
export class SocialError extends Error {}
/** `what` says what failed; a function the server lacks means the server is behind the app. */
function fail(message: string, what = "finish that", error?: { code?: string } | null): never {
  if (isMissingFunction(error ?? null)) {
    markServerBehind();
    throw new SocialError(`${SERVER_UPDATE_MESSAGE}.`);
  }
  const code = Object.keys(MESSAGES).find((k) => message.includes(k));
  throw new SocialError(code ? MESSAGES[code] : failureText(what, { message }));
}

async function call(fn: string, args: Record<string, unknown> = {}): Promise<unknown> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) fail(error.message, WHAT[fn] ?? fn.replace(/_/g, " "), error);
  return data;
}

// ---------- friends ----------

export const myFriends = async (): Promise<Friend[]> =>
  all(await call("my_friends"), (r) => {
    const p = profile(r);
    return p && oneOf(r.status, ["pending", "accepted"] as const) ? { ...p, status: r.status, incoming: r.incoming === true, since: str(r.since) ?? "" } : null;
  });
/** A miss ("no_such_account") comes back as a value, not an error, so the server can count it (SOC-12). */
export async function requestFriend(handle: string): Promise<"pending" | "accepted" | "friends"> {
  const r = str(await call("request_friend", { p_handle: handle }));
  return r === "pending" || r === "accepted" || r === "friends" ? r : fail("no_such_account");
}
export const respondFriend = (id: string, accept: boolean) => call("respond_friend", { p_account: id, p_accept: accept }).then(() => undefined);
export const removeFriend = (id: string) => call("remove_friend", { p_account: id }).then(() => undefined);
export const unblockAccount = (id: string) => call("unblock_account", { p_account: id }).then(() => undefined);
export const myBlocks = async (): Promise<Profile[]> => all(await call("my_blocks"), (r) => profile(r));
export const blockAccount = (id: string) => call("block_account", { p_account: id }).then(() => undefined);
export async function reportAccount(id: string, body: string, appVersion: string, platform: string) {
  const { error } = await supabase.from("reports").insert({ name: "Account report", email: "in-app@momentum.invalid", body, app_version: appVersion, platform, reported_id: id });
  if (error) fail(error.message, "send the report", error);
}

// ---------- invite links ----------

/** `maxUses` omitted: the server's default (friend links: unlimited). */
export async function createFriendInvite(maxUses?: number | null): Promise<string> {
  const c = await call("create_friend_invite", maxUses === undefined ? {} : { p_max_uses: maxUses });
  return isInviteCode(c) ? c : fail("bad reply");
}
/** `maxUses` omitted: the server's default (share links: one use); null is unlimited. */
export async function createShareInvite(shareId: string, role: "editor" | "viewer", maxUses?: number | null): Promise<string> {
  const c = await call("create_share_invite", { p_share: shareId, p_role: role, ...(maxUses === undefined ? {} : { p_max_uses: maxUses }) });
  return isInviteCode(c) ? c : fail("bad reply");
}
export const myInvites = async (): Promise<MyInvite[]> =>
  all(await call("my_invites"), (r) =>
    typeof r.code === "string" && oneOf(r.kind, ["friend", "share"] as const)
      ? { code: r.code, kind: r.kind, shareId: str(r.share_id), shareName: str(r.share_name), role: oneOf(r.role, ["editor", "viewer"] as const) ? r.role : null,
          maxUses: typeof r.max_uses === "number" ? r.max_uses : null, uses: Number(r.uses) || 0, expiresAt: str(r.expires_at) ?? "" }
      : null);
export const revokeInvite = (code: string) => call("revoke_invite", { p_code: code }).then(() => undefined);
export const inviteInfo = async (code: string): Promise<InviteInfo | null> =>
  all(await call("invite_info", { p_code: code }), (r) => {
    const creator = profile(r, "creator");
    return creator && oneOf(r.kind, ["friend", "share"] as const)
      ? { kind: r.kind, creator, shareName: str(r.share_name), role: oneOf(r.role, ["editor", "viewer"] as const) ? r.role : null, expiresAt: str(r.expires_at) ?? "" }
      : null;
  })[0] ?? null;
export async function redeemInvite(code: string): Promise<{ kind: "friend"; account: string } | { kind: "share"; shareId: string }> {
  const r = await call("redeem_invite", { p_code: code });
  if (rec(r) && r.kind === "friend" && typeof r.account === "string") return { kind: "friend", account: r.account };
  if (rec(r) && r.kind === "share" && typeof r.share_id === "string") return { kind: "share", shareId: r.share_id };
  return fail("bad reply");
}

// ---------- shares ----------

export const myShares = async (): Promise<Share[]> =>
  all(await call("my_shares"), (r) =>
    typeof r.share_id === "string" && typeof r.owner_id === "string" && typeof r.container_id === "string"
      && oneOf(r.kind, ["folder", "list"] as const) && oneOf(r.role, ["owner", "editor", "viewer"] as const) && oneOf(r.status, ["invited", "active"] as const)
      ? { shareId: r.share_id, ownerId: r.owner_id, kind: r.kind, containerId: r.container_id, name: str(r.name), role: r.role, status: r.status, members: Number(r.members) || 0 }
      : null);
export const shareMembers = async (shareId: string): Promise<Member[]> =>
  all(await call("share_people", { p_share: shareId }), (r) => {
    const p = profile(r, "account_id");
    return p && oneOf(r.role, ["owner", "editor", "viewer"] as const) && oneOf(r.status, ["invited", "active"] as const)
      ? { ...p, role: r.role, status: r.status, joinedAt: str(r.joined_at) ?? "" } : null;
  });
export const createShare = async (kind: ShareKind, containerId: string) => str(await call("create_share", { p_kind: kind, p_container: containerId })) ?? fail("bad reply");
export const inviteToShare = (shareId: string, friendId: string, role: "editor" | "viewer") => call("invite_to_share", { p_share: shareId, p_friend: friendId, p_role: role }).then(() => undefined);
export const setMemberRole = (shareId: string, id: string, role: "editor" | "viewer") => call("set_member_role", { p_share: shareId, p_account: id, p_role: role }).then(() => undefined);
export const respondShare = (shareId: string, accept: boolean) => call("respond_share", { p_share: shareId, p_accept: accept }).then(() => undefined);
export const removeMember = (shareId: string, id: string) => call("remove_member", { p_share: shareId, p_account: id }).then(() => undefined);
export const deleteShare = (shareId: string) => call("delete_share", { p_share: shareId }).then(() => undefined);
export const transferShare = (shareId: string, to: string) => call("transfer_share", { p_share: shareId, p_to: to }).then(() => undefined);
/** Who would gain access if something moved into this list or folder (the move confirmation, D135). */
export const audience = async (kind: ShareKind, id: string): Promise<Profile[]> => all(await call("audience", { p_kind: kind, p_id: id }), (r) => profile(r, "account_id"));

// ---------- comments on shared tasks (FEAT-14) ----------

/** A row from `task_comments`; the author's profile rides along. Exported for the boundary test. */
const commentRow = (r: Raw): TaskComment | null => {
  const p = profile(r, "author_id");
  return p && typeof r.id === "string" && typeof r.body === "string" && typeof r.created_at === "string"
    ? { ...p, commentId: r.id, body: r.body, createdAt: r.created_at, editedAt: str(r.edited_at), mine: r.mine === true }
    : null;
};
export const taskComments = async (taskId: string): Promise<TaskComment[]> => all(await call("task_comments", { p_task: taskId }), commentRow);
export const addTaskComment = (taskId: string, body: string) => call("add_task_comment", { p_task: taskId, p_body: body }).then(() => undefined);
export const editTaskComment = (id: string, body: string) => call("edit_task_comment", { p_id: id, p_body: body }).then(() => undefined);
export const deleteTaskComment = (id: string) => call("delete_task_comment", { p_id: id }).then(() => undefined);

// ---------- chat on shared lists (D403) ----------

const messageRow = (r: Raw): ChatMessage | null => {
  const p = profile(r, "author_id");
  return p && typeof r.id === "string" && typeof r.body === "string" && typeof r.created_at === "string" && oneOf(r.kind, ["text", "command"] as const)
    ? { ...p, messageId: r.id, body: r.body, kind: r.kind, createdAt: r.created_at, mine: r.mine === true }
    : null;
};
/** Null when the list isn't shared with you (or not at all). */
export async function listChat(listId: string): Promise<ListChat | null> {
  const r = await call("list_chat", { p_list: listId });
  return rec(r) ? { on: r.on === true, owner: r.owner === true, messages: all(r.messages, messageRow) } : null;
}
export const setListChat = (listId: string, on: boolean) => call("set_list_chat", { p_list: listId, p_on: on }).then(() => undefined);
export const postListMessage = (listId: string, body: string, kind: "text" | "command") => call("post_list_message", { p_list: listId, p_body: body, p_kind: kind }).then(() => undefined);

// ---------- sent tasks ----------

/** Sends through the inbound function (ADR 0008), which checks the friendship. */
export async function sendTask(to: string, task: SentPayload): Promise<void> {
  const { error } = await supabase.functions.invoke("inbound/send", { body: { to, task } });
  if (error) {
    const res = typeof error === "object" && "context" in error && error.context instanceof Response ? error.context : null;
    const body: unknown = res ? await res.json().catch(() => null) : null;
    const reason = typeof body === "object" && body !== null && "error" in body && typeof body.error === "string" ? body.error : error.message;
    fail(reason, "send the task");
  }
}
export const incomingTasks = async (): Promise<IncomingTask[]> =>
  all(await call("incoming_tasks"), (r) => {
    const sender = profile(r, "sender");
    const p = payload(r.payload);
    return sender && p && typeof r.id === "string" ? { id: r.id, sender, payload: p, createdAt: str(r.created_at) ?? "" } : null;
  });
export const outgoingTasks = async (): Promise<OutgoingTask[]> =>
  all(await call("outgoing_tasks"), (r) =>
    typeof r.id === "string" && typeof r.recipient === "string" && oneOf(r.status, ["pending", "accepted", "declined"] as const)
      ? { id: r.id, recipientId: r.recipient, handle: str(r.handle), title: str(r.title) ?? "", status: r.status, createdAt: str(r.created_at) ?? "" } : null);
/** Accepting returns the new Inbox task's id (it arrives with the next pull). */
export const respondSentTask = async (id: string, accept: boolean) => str(await call("respond_sent_task", { p_id: id, p_accept: accept }));

// ---------- who can send you requests ----------

export async function allowRequests(me: string): Promise<boolean> {
  const { data } = await supabase.from("profiles").select("allow_requests").eq("id", me).maybeSingle();
  return data?.allow_requests !== "none";
}
export async function setAllowRequests(on: boolean, me: string) {
  const { error } = await supabase.from("profiles").update({ allow_requests: on ? "everyone" : "none" }).eq("id", me);
  if (error) fail(error.message, "change who can send you requests", error);
}

/** Puts the profile picture (a data URL, or null) on the profile, where friends read it (D398). */
export async function setProfileAvatar(avatar: string | null, me: string) {
  const { error } = await supabase.from("profiles").update({ avatar }).eq("id", me);
  if (error) fail(error.message, "share your profile picture", error);
}

// ---------- online status (D399) ----------

/** A friend is online while their last touch is this recent; apps touch every minute. */
export const ONLINE_MS = 120_000;
/** Marks this account online. Best effort: an old server without it just shows no one online. */
export const touchPresence = () => supabase.rpc("touch_presence").then(() => undefined, () => undefined);
/** Friends' last touch: id → ISO time. Empty on an old server, so Friends still loads. */
export async function friendsSeen(me: string): Promise<Record<string, string>> {
  const { data, error } = await supabase.from("presence").select("account_id, seen_at").neq("account_id", me).gt("seen_at", new Date(Date.now() - ONLINE_MS).toISOString());
  if (error) return {};
  return Object.fromEntries(all(data, (r) => (typeof r.account_id === "string" && typeof r.seen_at === "string" ? [r.account_id, r.seen_at] as const : null)));
}
export async function sharePresence(me: string): Promise<boolean> {
  const { data } = await supabase.from("profiles").select("share_presence").eq("id", me).maybeSingle();
  return data?.share_presence !== false;
}
export async function setSharePresence(on: boolean, me: string) {
  const { error } = await supabase.from("profiles").update({ share_presence: on }).eq("id", me);
  if (error) fail(error.message, "change who sees you online", error);
}

// ---------- shared progress (D402) ----------

export async function shareStats(me: string): Promise<StatGroup[]> {
  const { data, error } = await supabase.from("profiles").select("share_stats").eq("id", me).maybeSingle();
  if (error) fail(error.message, "check what progress you share", error);
  return statGroups(data?.share_stats);
}
export async function setShareStats(groups: readonly StatGroup[], me: string) {
  const { error } = await supabase.from("profiles").update({ share_stats: groups }).eq("id", me);
  if (error) fail(error.message, "change what progress you share", error);
}
/** Sends this week's totals; the server keeps only the groups you share. */
export const publishStats = (data: Progress) => call("publish_stats", { p_data: data }).then(() => undefined);
/** A friend's shared progress; null when you aren't friends. */
export const friendStats = async (id: string): Promise<FriendProgress | null> => parseFriendProgress(await call("friend_stats", { p_friend: id }));

// ---------- Focus together ----------

export async function setShareFocus(on: boolean, me: string) {
  const { error } = await supabase.from("profiles").update({ share_focus: on }).eq("id", me);
  if (error) fail(error.message, "change Focus sharing");
}
/** Publishes a running session's end (or null when it stops); a no-op unless sharing is on. */
export const setFocus = (endsAt: string | null) => call("set_focus", { p_ends_at: endsAt }).then(() => undefined);
export async function friendsFocusing(me: string): Promise<{ id: string; endsAt: string }[]> {
  const { data, error } = await supabase.from("focus_status").select("account_id, ends_at").neq("account_id", me).gt("ends_at", new Date().toISOString());
  if (error) fail(error.message, "check who is focusing");
  return all(data, (r) => (typeof r.account_id === "string" && typeof r.ends_at === "string" ? { id: r.account_id, endsAt: r.ends_at } : null));
}

// ---------- check-in buddies ----------

export const buddyHabits = async (): Promise<BuddyHabit[]> =>
  all(await call("buddy_habits"), (r) => {
    const owner = profile(r, "owner_id");
    return owner && typeof r.habit_id === "string"
      ? { owner, habitId: r.habit_id, name: str(r.name) ?? "", today: Number(r.today) || 0, canNudge: r.can_nudge === true } : null;
  });
export const myBuddies = async (): Promise<MyBuddy[]> =>
  all(await call("my_buddies"), (r) =>
    typeof r.habit_id === "string" && typeof r.buddy_id === "string" ? { habitId: r.habit_id, buddyId: r.buddy_id, handle: str(r.handle), nudges: r.nudges !== false } : null);
export const setBuddies = (habitId: string, buddies: string[], nudges: boolean) => call("set_buddies", { p_habit: habitId, p_buddies: buddies, p_nudges: nudges }).then(() => undefined);
export const buddyDecline = (owner: string, habitId: string) => call("buddy_decline", { p_owner: owner, p_habit: habitId }).then(() => undefined);
export const nudge = (owner: string, habitId: string) => call("nudge", { p_owner: owner, p_habit: habitId }).then(() => undefined);

// ---------- Webhook ----------

export const webhookAccess = async (): Promise<Access | null> => {
  const a = await call("webhook_access");
  return rec(a) ? { scopes: normaliseScopes(a.scopes), confirmDelete: a.confirm_delete !== false } : null;
};
export const setWebhookScopes = (a: Access) => call("set_webhook_scopes", { p_scopes: a.scopes, p_confirm_delete: a.confirmDelete }).then(() => undefined);

// ---------- agents and approvals (D372, D379) ----------

export const myAgents = async (): Promise<RemoteAgent[]> =>
  all(await call("my_agents"), (r) =>
    typeof r.id === "string" ? { id: r.id, name: str(r.name) ?? "Agent", clientName: str(r.client_name) ?? "", scopes: normaliseScopes(r.scopes), confirmDelete: r.confirm_delete !== false, createdAt: str(r.created_at) ?? "", lastUsedAt: str(r.last_used_at) } : null);
export const renameAgent = (id: string, name: string) => call("rename_agent", { p_id: id, p_name: name }).then(() => undefined);
/** Narrowing only (D372): the server refuses more access. */
export const narrowAgent = (id: string, scopes: AgentScope[]) => call("narrow_agent", { p_id: id, p_scopes: scopes }).then(() => undefined);
export const revokeAgent = (id: string) => call("revoke_agent", { p_id: id }).then(() => undefined);
/** Unanswered approvals. A server without them (schema < 32) has none: this must not mark the server behind for Friends. */
export async function myApprovals(): Promise<Approval[]> {
  const { data, error } = await supabase.rpc("my_approvals");
  if (error) return [];
  return all(data, (r) =>
    typeof r.id === "string" && oneOf(r.source, ["remote", "webhook"] as const)
      ? { id: r.id, source: r.source, name: str(r.name) ?? "Agent", summary: str(r.summary) ?? "", createdAt: str(r.created_at) ?? "", expiresAt: str(r.expires_at) ?? "" } : null);
}
export const answerApproval = (id: string, approve: boolean) => call("answer_approval", { p_id: id, p_approve: approve }).then(() => undefined);
export const hasWebhook = async () => (await call("has_webhook")) === true;
export async function createWebhook(): Promise<string> {
  const s = await call("create_webhook");
  return typeof s === "string" && /^[0-9a-f]{48}$/.test(s) ? s : fail("bad reply");
}
export const deleteWebhook = () => call("delete_webhook").then(() => undefined);
/** The webhook's URL; the secret goes in the `X-Webhook-Secret` header, out of request logs (SOC-21). */
export const webhookEndpoint = () => `${projectUrl}/functions/v1/inbound/webhook`;
