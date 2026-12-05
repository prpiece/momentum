import { Link2, UserPlus, Users } from "lucide-react";
import { type FormEvent, useEffect, useMemo, useState } from "react";
import { Dialog } from "../../components/ui/Dialog";
import { EmptyState } from "../../components/ui/EmptyState";
import { PageHead } from "../../components/ui/PageHead";
import { handleFrom, inviteUrl } from "../../domain/invite";
import { useSync } from "../../lib/sync/engine";
import { useServerVersion } from "../../lib/sync/serverVersion";
import * as api from "../../lib/sync/social";
import { useData } from "../../stores/data";
import { useHabits } from "../../stores/habits";
import { isOnline, openInvite, refreshSocial, useSocial } from "../../stores/social";
import { toast } from "../../stores/toast";
import { openSettingsPage } from "../../stores/settings";
import { go } from "../../stores/ui";
import { BlockedSection } from "./BlockedSection";
import { BuddiesSection } from "./BuddiesSection";
import { FriendRow } from "./FriendRow";
import { InviteLinks } from "./InviteLinks";
import { SharedLists } from "./SharedLists";
import { ShareProgress } from "./ShareProgress";
import { RequestsSection } from "./RequestsSection";
import { ServerUpdateNotice } from "./ServerUpdateNotice";
import { copyText } from "./attempt";

const STATUS = { pending: "Waiting", accepted: "Accepted", declined: "Declined" } as const;

/** Paste a link someone sent you; works signed out too (the code is kept until you sign in). */
function OpenInvite() {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const open = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || !text.trim()) return;
    setBusy(true);
    try {
      const r = await openInvite(text);
      toast(
        r === "invalid"
          ? "That doesn't look like a Momentum invite link."
          : r === "saved"
            ? "Saved. It's applied when you sign in."
            : r === "friend"
              ? "You're now friends."
              : "You joined the share.",
      );
      if (r !== "invalid") setText("");
    } catch (err) {
      toast(err instanceof api.SocialError ? err.message : "Couldn't open that link.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={open} className="flex items-center gap-2">
      <div className="input-wrap min-w-0 flex-1">
        <Link2 size={16} aria-hidden />
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Paste an invite link" aria-label="Open an invite link" />
      </div>
      <button type="submit" className="btn btn-secondary" disabled={busy || !text.trim()}>
        Open
      </button>
    </form>
  );
}

function AddFriend() {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const handle = handleFrom(text);
  const add = async (e: FormEvent) => {
    e.preventDefault();
    if (!handle) return;
    setBusy(true);
    try {
      const r = await api.requestFriend(handle);
      toast(r === "pending" ? `Request sent to @${handle}.` : r === "accepted" ? `You and @${handle} are friends now.` : `You're already friends with @${handle}.`);
      setText("");
      await refreshSocial();
    } catch (err) {
      toast(err instanceof api.SocialError ? err.message : "Couldn't send the request.");
    }
    setBusy(false);
  };
  return (
    <form onSubmit={add} className="flex items-center gap-2">
      <div className="input-wrap min-w-0 flex-1">
        <span aria-hidden className="text-muted">@</span>
        <input value={text.replace(/^@/, "")} onChange={(e) => setText(e.target.value)} placeholder="handle" aria-label="Add friend by handle" />
      </div>
      <button type="submit" className="btn btn-primary" disabled={!handle || busy}>
        Add friend
      </button>
    </form>
  );
}

/** Whether friends see when your app is open (D399, on by default). */
function ShareOnline() {
  const me = useSync((s) => s.account);
  const [on, setOn] = useState<boolean | null>(null);
  useEffect(() => {
    if (me) api.sharePresence(me).then(setOn, () => setOn(null));
  }, [me]);
  if (!me || on === null) return null;
  const change = async (next: boolean) => {
    try {
      await api.setSharePresence(next, me);
      setOn(next);
      if (next) void api.touchPresence();
    } catch (e) {
      toast(e instanceof api.SocialError ? e.message : "Couldn't change that.");
    }
  };
  return (
    <label className="flex items-center gap-2 text-[length:var(--fs-sm)] text-fg-2">
      <input type="checkbox" checked={on} onChange={(e) => void change(e.target.checked)} />
      Show friends when I'm online
    </label>
  );
}

/** Whether strangers can send you friend requests by handle (SOC-12). Invite links still work. */
function AllowRequests() {
  const me = useSync((s) => s.account);
  const [on, setOn] = useState<boolean | null>(null);
  useEffect(() => {
    if (me) api.allowRequests(me).then(setOn, () => setOn(null));
  }, [me]);
  if (!me || on === null) return null;
  const change = async (next: boolean) => {
    try {
      await api.setAllowRequests(next, me);
      setOn(next);
    } catch (e) {
      toast(e instanceof api.SocialError ? e.message : "Couldn't change that.");
    }
  };
  return (
    <label className="flex items-center gap-2 text-[length:var(--fs-sm)] text-fg-2">
      <input type="checkbox" checked={on} onChange={(e) => void change(e.target.checked)} />
      Let people find me by handle and send friend requests
    </label>
  );
}

function Signed() {
  const [linksTick, setLinksTick] = useState(0);
  const [adding, setAdding] = useState(false);
  const me = useSync((s) => s.account) ?? "";
  const all = useSocial((s) => s.friends);
  const outgoing = useSocial((s) => s.outgoingTasks);
  const shares = useSocial((s) => s.shares);
  const myBuddies = useSocial((s) => s.myBuddies);
  const focusing = useSocial((s) => s.focusing);
  const seen = useSocial((s) => s.seen);
  useSocial((s) => s.tick); // re-render each minute so "online" lapses
  const habits = useHabits((s) => s.habits);
  const lists = useData((s) => s.lists);
  const folders = useData((s) => s.folders);
  const loaded = useSocial((s) => s.loaded);
  const friends = useMemo(() => all.filter((f) => f.status === "accepted" || !f.incoming), [all]);
  const behind = useServerVersion((s) => s.state) === "behind";
  const [members, setMembers] = useState<Record<string, api.Member[]>>({});
  // Opening Friends always shows the latest requests, whatever Realtime missed.
  useEffect(() => void refreshSocial(), []);

  // Who is in each share, to say what you share with whom.
  const shareKey = shares.filter((s) => s.status === "active").map((s) => `${s.shareId}:${s.members}`).join(",");
  useEffect(() => {
    let live = true;
    const ids = shareKey ? shareKey.split(",").map((x) => x.split(":")[0]) : [];
    void Promise.all(ids.map((id) => api.shareMembers(id).then((m) => [id, m] as const, () => [id, []] as const))).then((rows) => live && setMembers(Object.fromEntries(rows)));
    return () => void (live = false);
  }, [shareKey]);

  const sharedWith = (friendId: string) => [
    ...shares.filter((s) => s.status === "active" && members[s.shareId]?.some((m) => m.id === friendId)).map((s) => s.name ?? (s.kind === "list" ? lists[s.containerId]?.name : folders[s.containerId]?.name) ?? `Shared ${s.kind}`),
    ...[...new Set(myBuddies.filter((b) => b.buddyId === friendId).map((b) => habits[b.habitId]?.name).filter((n): n is string => !!n))].map((n) => `${n} check-ins`),
  ];

  const copy = async () => {
    try {
      const url = inviteUrl(await api.createFriendInvite());
      toast((await copyText(url)) ? "Invite link copied. It works for 14 days; revoke it below any time." : url);
      setLinksTick((n) => n + 1);
    } catch (e) {
      toast(e instanceof api.SocialError ? e.message : "Couldn't make a link.");
    }
  };

  if (behind)
    return (
      <div className="flex w-full flex-col gap-6 px-[var(--gutter)] pb-10 pt-2">
        <PageHead title="Friends" />
        <ServerUpdateNotice />
      </div>
    );

  return (
    <div className="flex h-full min-h-0 w-full flex-col gap-[22px] overflow-y-auto px-[var(--gutter)] pb-8 pt-2">
      <PageHead title="Friends" sub="Each friend sees only what you share with them.">
        <button type="button" className="btn btn-primary" onClick={() => setAdding(true)}>
          <UserPlus size={16} strokeWidth={1.75} /> Add a friend
        </button>
      </PageHead>

      <div className="grid grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] gap-7 max-[1023px]:grid-cols-1">
        <section aria-label="People" className="flex flex-col gap-2 self-start">
          <h2 className="text-[length:var(--fs-base)] font-semibold text-fg-2">People</h2>
          {friends.length ? (
            <ul className="flex flex-col gap-2.5">
              {friends.map((f) => {
                const ends = focusing[f.id];
                const activeEnds = ends && Date.parse(ends) > Date.now() ? ends : undefined;
                return <FriendRow key={f.id} friend={f} focusEnds={activeEnds} online={isOnline(seen, f.id)} shared={sharedWith(f.id)} />;
              })}
            </ul>
          ) : (
            <p className="text-muted">{loaded ? "No friends yet. Add one by handle, or copy your invite link and send it." : "Loading…"}</p>
          )}
          <ShareOnline />
          <ShareProgress />
        </section>
        <div className="flex flex-col gap-[22px]">
          <SharedLists members={members} meId={me} />
          <BuddiesSection />
          <RequestsSection />
        </div>
      </div>

      <InviteLinks reload={linksTick} />

      <BlockedSection reload={all} />

      {outgoing.length > 0 && (
        <section aria-label="Sent tasks" className="flex flex-col gap-2">
          <h2 className="text-[length:var(--fs-base)] font-semibold text-fg-2">Sent tasks</h2>
          <ul className="overflow-hidden rounded-card border border-border bg-surface [&>li+li]:border-t [&>li+li]:border-border">
            {outgoing.map((o) => (
              <li key={o.id} className="flex min-h-[var(--row)] items-center gap-3 px-3.5">
                <span className="min-w-0 flex-1 truncate">{o.title}</span>
                <span className="shrink-0 text-[length:var(--fs-sm)] text-muted">@{o.handle ?? "friend"}</span>
                <span className="w-20 shrink-0 text-right text-[length:var(--fs-sm)] font-medium">{STATUS[o.status]}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {adding && (
        <Dialog label="Add a friend" onClose={() => setAdding(false)} width="max-w-md">
          <div className="space-y-3 p-6">
            <h2 className="t-heading">Add a friend</h2>
            <AddFriend />
            <OpenInvite />
            <AllowRequests />
            <div className="flex justify-between gap-2 border-t border-border pt-4">
              <button type="button" className="btn btn-secondary" onClick={() => void copy()}>
                <Link2 size={16} strokeWidth={1.75} /> Copy invite link
              </button>
              <button type="button" className="btn btn-ghost" onClick={() => setAdding(false)}>
                Done
              </button>
            </div>
          </div>
        </Dialog>
      )}
    </div>
  );
}

export function FriendsView() {
  const account = useSync((s) => s.account);
  if (account) return <Signed />;
  return (
    <EmptyState icon={Users} title="Friends">
      <p>Sign in to add friends, send them tasks, share lists and focus together.</p>
      <div className="mx-auto mt-4 max-w-sm space-y-3">
        <button type="button" className="btn btn-primary" onClick={() => (openSettingsPage("settings-account"), go("settings"))}>
          Open Settings → Account
        </button>
        <OpenInvite />
      </div>
    </EmptyState>
  );
}
