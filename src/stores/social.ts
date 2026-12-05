/*
 * Friends and everything done with them (v1.4, D260), for both apps. Lives in memory: it is the
 * server's view, refreshed on sign-in, on Realtime events and every few minutes. Nothing here is
 * stored locally except an invite code opened while signed out.
 */
import { create } from "zustand";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { inviteCodeFrom } from "../domain/invite";
import { canEdit } from "../domain/shareAccess";
import * as api from "../lib/sync/social";
import { checkServerVersion, resetServerVersion, serverBehind } from "../lib/sync/serverVersion";
import { setLocalState, state, syncNow, useSync } from "../lib/sync/engine";
import { supabase } from "../lib/sync/supabase";
import { setEditGuard, useData } from "./data";
import { useHabits } from "./habits";

export type Social = {
  loaded: boolean;
  friends: api.Friend[];
  incomingTasks: api.IncomingTask[];
  outgoingTasks: api.OutgoingTask[];
  shares: api.Share[];
  buddyHabits: api.BuddyHabit[];
  myBuddies: api.MyBuddy[];
  /** Friends with a published focus session running: id → end (ISO). */
  focusing: Record<string, string>;
  /** Remote agents' and chats' requests waiting for the user (D379). */
  approvals: api.Approval[];
  /** Friends' last sign of life: id → ISO time (D399). Read it through `isOnline`. */
  seen: Record<string, string>;
  /** Bumped every minute so "online" lapses without an event. */
  tick: number;
};

const empty: Social = { loaded: false, friends: [], incomingTasks: [], outgoingTasks: [], shares: [], buddyHabits: [], myBuddies: [], focusing: {}, approvals: [], seen: {}, tick: 0 };
export const useSocial = create<Social>(() => empty);

/** Requests waiting on you: the badge on Friends. */
/** Whether a friend's app touched its presence within `ONLINE_MS` (D399). */
export const isOnline = (seen: Social["seen"], id: string) => {
  const t = seen[id];
  return !!t && Date.now() - Date.parse(t) < api.ONLINE_MS;
};

export const requestCount = (s: Social) =>
  s.friends.filter((f) => f.status === "pending" && f.incoming).length + s.incomingTasks.length + s.shares.filter((x) => x.status === "invited").length;

/** Each app shows a nudge its own way (desktop: a native notification; phone: expo-notifications). */
let onNudge: (from: api.Profile | null, habitName: string | null) => void = () => undefined;
export const setNudgeHandler = (fn: typeof onNudge) => void (onNudge = fn);

/** Each app notifies about a friend starting a focus session its own way. */
let onFriendFocusStart: (friend: api.Friend, endsAt: string) => void = () => undefined;
export const setFriendFocusHandler = (fn: typeof onFriendFocusStart) => void (onFriendFocusStart = fn);

let refreshing: Promise<void> | null = null;
let dirty = false;
/** One refresh at a time. A call during a refresh reruns it once afterwards, so an action's own change is never missed (SOC-16). */
export function refreshSocial(): Promise<void> {
  if (!useSync.getState().account) return Promise.resolve();
  if (refreshing) {
    dirty = true;
    return refreshing;
  }
  const load = async () => {
    const me = useSync.getState().account;
    if (!me) return;
    // An old server lacks these calls: say so once (Friends, Connections) rather than fail each one (D289).
    await checkServerVersion().catch(() => undefined);
    if (useSync.getState().account !== me) return;
    if (serverBehind()) return void useSocial.setState({ ...empty, loaded: true });
    const [friends, incomingTasks, outgoingTasks, shares, buddyHabits, myBuddies, focus, approvals, seen] = await Promise.all([
      api.myFriends(), api.incomingTasks(), api.outgoingTasks(), api.myShares(), api.buddyHabits(), api.myBuddies(), api.friendsFocusing(me), api.myApprovals(), api.friendsSeen(me),
    ]);
    if (useSync.getState().account !== me) return;
    useSocial.setState({ loaded: true, friends, incomingTasks, outgoingTasks, shares, buddyHabits, myBuddies, focusing: Object.fromEntries(focus.map((f) => [f.id, f.endsAt])), approvals, seen });
  };
  refreshing = (async () => {
    do {
      dirty = false;
      await load();
    } while (dirty);
  })().catch((e) => console.error("social refresh failed", e)).finally(() => (refreshing = null));
  return refreshing;
}

/** Runs an action, then refreshes (and pulls, when it changed records). */
export async function act<T>(fn: () => Promise<T>, pull = false): Promise<T> {
  const out = await fn();
  await refreshSocial();
  if (pull) void syncNow();
  return out;
}

/** Answers a remote agent's or a chat's request; the server pings the other devices so they drop it too (D379). */
export const answerRemoteApproval = (id: string, approve: boolean) => act(() => api.answerApproval(id, approve));

// ---------- invite links ----------

/**
 * Opens an invite link. Signed out, the code is kept and applied after sign-in (D261).
 * Returns what happened, for the toast.
 */
export async function openInvite(link: string): Promise<"saved" | "friend" | "share" | "invalid"> {
  const code = inviteCodeFrom(link);
  if (!code) return "invalid";
  if (!useSync.getState().account) {
    await setLocalState("pending_invite", code);
    return "saved";
  }
  const r = await act(() => api.redeemInvite(code), true);
  return r.kind;
}

async function applyPendingInvite() {
  const code = await state("pending_invite");
  if (!code) return;
  await setLocalState("pending_invite", "");
  await openInvite(code).catch((e) => console.error("pending invite failed", e));
}

// ---------- live updates ----------

let channel: RealtimeChannel | null = null;
let timer: ReturnType<typeof setInterval> | null = null;
let heartbeat: ReturnType<typeof setInterval> | null = null;

function start(me: string) {
  stop();
  void refreshSocial();
  void applyPendingInvite();
  let seenSub = false;
  channel = supabase
    .channel(`social:${me}`)
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "nudges", filter: `to_id=eq.${me}` }, (e) => {
      const n = e.new as { from_id?: string; habit_id?: string };
      const s = useSocial.getState();
      const from = s.friends.find((f) => f.id === n.from_id) ?? null;
      onNudge(from, (n.habit_id && useHabits.getState().habits[n.habit_id]?.name) || null);
    })
    .on("postgres_changes", { event: "*", schema: "public", table: "sent_tasks" }, () => void refreshSocial())
    // Friend requests and share changes: the server touches this account's own ping row (RLS-private).
    .on("postgres_changes", { event: "*", schema: "public", table: "social_pings", filter: `account_id=eq.${me}` }, () => void refreshSocial())
    .on("postgres_changes", { event: "*", schema: "public", table: "focus_status" }, (e) => {
      const r = e.new as { account_id?: string; ends_at?: string | null };
      if (!r.account_id || r.account_id === me) return;
      const prev = useSocial.getState();
      const prevEnd = prev.focusing[r.account_id];
      const wasFocusing = !!prevEnd && Date.parse(prevEnd) > Date.now();
      const focusing = { ...prev.focusing };
      const nowFocusing = !!r.ends_at && Date.parse(r.ends_at) > Date.now();
      if (nowFocusing && r.ends_at) focusing[r.account_id] = r.ends_at;
      else delete focusing[r.account_id];
      useSocial.setState({ focusing });
      if (nowFocusing && r.ends_at && !wasFocusing) {
        const friend = prev.friends.find((f) => f.id === r.account_id && f.status === "accepted");
        if (friend) onFriendFocusStart(friend, r.ends_at);
      }
    })
    .on("postgres_changes", { event: "*", schema: "public", table: "presence" }, (e) => {
      const r = e.new as { account_id?: string; seen_at?: string };
      if (r.account_id && r.seen_at && r.account_id !== me) useSocial.setState({ seen: { ...useSocial.getState().seen, [r.account_id]: r.seen_at } });
    })
    .subscribe((status) => {
      if (status === "SUBSCRIBED") {
        if (seenSub) void refreshSocial();
        seenSub = true;
      }
    });
  // Online while the app runs (D399). ponytail: quitting isn't announced, so a friend shows online up to ONLINE_MS after.
  void api.touchPresence();
  heartbeat = setInterval(() => {
    void api.touchPresence();
    useSocial.setState((s) => ({ tick: s.tick + 1 }));
  }, 60_000);
  // A safety net for a dropped Realtime connection, or a server without social_pings (schema < 3).
  timer = setInterval(() => void refreshSocial(), 180_000);
}

function stop() {
  if (channel) void supabase.removeChannel(channel);
  if (timer) clearInterval(timer);
  if (heartbeat) clearInterval(heartbeat);
  channel = null;
  timer = null;
  heartbeat = null;
}

/** Call once at startup (each app's boot): follows sign-in and sign-out. */
export function startSocial() {
  // View-only shares block every edit path at the store (H11); TaskView reads the same rule for its UI.
  setEditGuard((listId) => {
    const { lists, folders } = useData.getState();
    return canEdit(listId, lists, folders, useSocial.getState().shares);
  });
  let current: string | null = null;
  const follow = (account: string | null) => {
    if (account === current) return;
    current = account;
    if (account) start(account);
    else {
      stop();
      resetServerVersion();
      useSocial.setState(empty);
    }
  };
  follow(useSync.getState().account);
  useSync.subscribe((s) => follow(s.account));
}
