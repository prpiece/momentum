/*
 * Chat on shared lists (D403): the chat of the list that's open, and running what was typed. Commands run here,
 * on the sender's app, through the same store actions as the UI, so view-only members can't change anything; the
 * chat records a one-line outcome. Online only; nothing is stored locally.
 */
import { format } from "date-fns";
import { create } from "zustand";
import { findAssignee } from "../../domain/assignee";
import { parseChatCommand, pickTask } from "../../domain/chatCommand";
import { fromLocalDate, toLocalDate } from "../../domain/dates";
import { sharesCoveringList } from "../../domain/shareAccess";
import type { Task } from "../../domain/types";
import { useSync } from "../../lib/sync/engine";
import * as api from "../../lib/sync/social";
import { mayEdit, updateTask, useData } from "../../stores/data";
import { peopleOf, useMembers } from "../../stores/members";
import { createFromText } from "../../stores/quickAddSubmit";
import { useSocial } from "../../stores/social";
import { toast } from "../../stores/toast";
import { toggleDone } from "../tasks/actions";
import { onChatPing, pingChat } from "./presence";

export type UnreadInfo = { count: number; mentions: number };
type Chat = { listId: string | null; chat: api.ListChat | null; open: boolean; unread: Record<string, UnreadInfo> };
export const useChat = create<Chat>(() => ({ listId: null, chat: null, open: false, unread: {} }));

const READ_KEY = "momentum:chat-read";
const POLL_MS = 45_000;

function loadLastRead(): Record<string, number> {
  try {
    const raw = typeof localStorage !== "undefined" ? localStorage.getItem(READ_KEY) : null;
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof v === "number" && Number.isFinite(v) && v > 0) out[k] = v;
    }
    return out;
  } catch {
    return {};
  }
}

function saveLastRead(map: Record<string, number>): void {
  try {
    if (typeof localStorage !== "undefined") localStorage.setItem(READ_KEY, JSON.stringify(map));
  } catch {
    // ignore storage errors
  }
}

let lastRead: Record<string, number> = loadLastRead();
let loadSeq = 0;
const seenMessages = new Set<string>();
const seededLists = new Set<string>();

function myIdentities(): { handle: string | null; name: string | null } {
  const me = useSync.getState().account;
  if (!me) return { handle: null, name: null };
  for (const members of Object.values(useMembers.getState().byShare)) {
    const found = members.find((m) => m.id === me);
    if (found) return { handle: found.handle?.toLowerCase() ?? null, name: found.displayName?.trim() || null };
  }
  return { handle: null, name: null };
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function isMentioned(body: string, id: { handle: string | null; name: string | null }): boolean {
  const tokens = [id.handle, id.name, id.name?.split(/\s+/)[0]].filter((x): x is string => !!x && x.length >= 2);
  return tokens.some((tok) => new RegExp(`(^|[^\\w])@${escapeRegExp(tok)}(?![\\w-])`, "i").test(body));
}

function setUnreadEntry(listId: string, info: UnreadInfo | null): void {
  const cur = useChat.getState().unread;
  const prev = cur[listId];
  if (!info || info.count <= 0) {
    if (!prev) return;
    const next = { ...cur };
    delete next[listId];
    useChat.setState({ unread: next });
    return;
  }
  if (prev && prev.count === info.count && prev.mentions === info.mentions) return;
  useChat.setState({ unread: { ...cur, [listId]: info } });
}

export function markChatRead(listId: string, at?: number): void {
  const ts = Math.max(lastRead[listId] ?? 0, at ?? Date.now());
  lastRead = { ...lastRead, [listId]: ts };
  saveLastRead(lastRead);
  setUnreadEntry(listId, null);
}

function ingestChat(listId: string, chat: api.ListChat | null): void {
  if (!chat || !chat.on) {
    seededLists.add(listId);
    setUnreadEntry(listId, null);
    return;
  }
  const wasSeeded = seededLists.has(listId);
  const meId = myIdentities();
  const listName = useData.getState().lists[listId]?.name ?? "Shared list";
  let latestTs = 0;
  for (const m of chat.messages) {
    const t = Date.parse(m.createdAt) || 0;
    if (t > latestTs) latestTs = t;
    if (!seenMessages.has(m.messageId)) {
      seenMessages.add(m.messageId);
      if (wasSeeded && !m.mine && typeof window !== "undefined") {
        const mentioned = isMentioned(m.body, meId);
        const senderName = m.displayName?.trim() || `@${m.handle}`;
        window.dispatchEvent(
          new CustomEvent("momentum:chat-incoming", {
            detail: { listId, listName, senderId: m.id, senderName, body: m.body, message: m, mentioned },
          }),
        );
      }
    }
  }
  seededLists.add(listId);

  const st = useChat.getState();
  if (st.listId === listId && st.open) {
    markChatRead(listId, Math.max(Date.now(), latestTs));
    return;
  }
  const lr = lastRead[listId] ?? 0;
  let count = 0;
  let mentions = 0;
  for (const m of chat.messages) {
    if (m.mine) continue;
    const t = Date.parse(m.createdAt) || 0;
    if (t > lr) {
      count += 1;
      if (isMentioned(m.body, meId)) mentions += 1;
    }
  }
  setUnreadEntry(listId, count > 0 ? { count, mentions } : null);
}

export async function loadChat(listId: string): Promise<api.ListChat | null> {
  const seq = ++loadSeq;
  const chat = await api.listChat(listId).catch(() => null);
  if (seq !== loadSeq) return chat;
  if (useChat.getState().listId === listId) useChat.setState({ chat });
  ingestChat(listId, chat);
  return chat;
}

/** Follows the open shared list's chat: loads it, and reloads when another member pings the channel. */
export function watchChat(listId: string): () => void {
  useChat.setState({ listId, chat: null });
  void loadChat(listId);
  const off = onChatPing(() => void loadChat(listId));
  return () => {
    off();
    if (useChat.getState().listId === listId) useChat.setState({ listId: null, chat: null, open: false });
  };
}

export function setChatOpen(open: boolean): void {
  useChat.setState({ open });
  if (open) {
    const id = useChat.getState().listId;
    if (id) markChatRead(id);
  }
}

export async function setChatOn(listId: string, on: boolean): Promise<boolean> {
  try {
    await api.setListChat(listId, on);
    if (useChat.getState().listId === listId) {
      pingChat();
      await loadChat(listId);
    } else if (!on) {
      setUnreadEntry(listId, null);
    }
    return true;
  } catch (e) {
    toast(e instanceof api.SocialError ? e.message : "Couldn't change the chat.");
    return false;
  }
}

/** Polls active shared lists for unread chat counts & mentions. */
export async function refreshChatUnread(): Promise<void> {
  if (!useSync.getState().account) {
    if (Object.keys(useChat.getState().unread).length > 0) useChat.setState({ unread: {} });
    return;
  }
  const activeShares = useSocial.getState().shares.filter((s) => s.status === "active");
  if (activeShares.length === 0) {
    if (Object.keys(useChat.getState().unread).length > 0) useChat.setState({ unread: {} });
    return;
  }
  const { lists, folders } = useData.getState();
  const sharedIds = Object.values(lists)
    .filter((l) => l.id !== "inbox" && !l.archived && sharesCoveringList(activeShares, folders, l).length > 0)
    .map((l) => l.id);

  const seq = loadSeq;
  const results = await Promise.all(sharedIds.map(async (id) => [id, await api.listChat(id).catch(() => null)] as const));
  for (const [id, chat] of results) {
    if (seq === loadSeq && useChat.getState().listId === id) useChat.setState({ chat });
    ingestChat(id, chat);
  }

  const activeSet = new Set(sharedIds);
  const cur = useChat.getState().unread;
  const stale = Object.keys(cur).filter((id) => !activeSet.has(id));
  if (stale.length > 0) {
    const next = { ...cur };
    for (const id of stale) delete next[id];
    useChat.setState({ unread: next });
  }
}

const isTestEnv = typeof process !== "undefined" && Boolean((process as { env?: Record<string, string | undefined> }).env?.VITEST);
if (!isTestEnv && typeof window !== "undefined") {
  let pollTimer: ReturnType<typeof setInterval> | null = null;
  let currentAccount: string | null = null;
  const syncPoll = (account: string | null) => {
    if (account === currentAccount) return;
    currentAccount = account;
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
    if (account) {
      void refreshChatUnread();
      pollTimer = setInterval(() => void refreshChatUnread(), POLL_MS);
    } else {
      seenMessages.clear();
      seededLists.clear();
      if (Object.keys(useChat.getState().unread).length > 0) useChat.setState({ unread: {} });
    }
  };
  syncPoll(useSync.getState().account);
  useSync.subscribe((s) => syncPoll(s.account));
  useSocial.subscribe((s, p) => {
    if (s.shares !== p.shares && useSync.getState().account) void refreshChatUnread();
  });
}

const when = (t: Task): string => {
  const s = t.schedule;
  const day = s.kind === "day" ? s.date : s.kind === "timed" ? toLocalDate(new Date(s.start)) : null;
  return day ? ` · ${format(fromLocalDate(day), "EEE d MMM")}` : "";
};

/** What a command did, in a line for the chat ("added “Essay” · Fri 5 Dec"); null when it did nothing (it said why). */
function run(listId: string, text: string): string | null {
  const c = parseChatCommand(text);
  if (c.kind === "text" || c.kind === "help") return null;
  if (c.kind === "invalid") return void toast(c.reason), null;
  if (!mayEdit(listId)) return void toast("This list is view only, so commands can't change it."), null;
  if (c.kind === "add") {
    const t = createFromText(c.text, { listId }, true, () => false);
    return t ? `added “${t.title}”${when(t)}` : (toast("Couldn't add that."), null);
  }
  const open = Object.values(useData.getState().tasks).filter((t) => t.listId === listId && t.status === "open" && !t.deletedAt);
  const pick = pickTask(c.query, open);
  if (pick.kind === "none") return void toast(`No open task here matches “${c.query}”.`), null;
  if (pick.kind === "many") return void toast(`Which one? ${pick.titles.map((x) => `“${x}”`).join(", ")}`), null;
  const t = pick.task;
  if (c.kind === "done") {
    toggleDone(t.id);
    return `completed “${t.title}”`;
  }
  if (/^@?(nobody|none)$/i.test(c.who)) {
    updateTask(t.id, { assigneeId: null });
    return `unassigned “${t.title}”`;
  }
  const people = peopleOf(listId);
  const id = findAssignee(c.who, useSync.getState().account, people);
  if (!id) return void toast(`@${c.who.replace(/^@/, "")} can't be assigned here. Only editors and the owner can.`), null;
  updateTask(t.id, { assigneeId: id });
  return `assigned “${t.title}” to @${people.find((p) => p.id === id)?.handle ?? c.who}`;
}

/** Sends a chat line: text as a message, a command run first and its outcome posted. Returns whether the box can clear. */
export async function sendChat(listId: string, text: string): Promise<boolean> {
  const c = parseChatCommand(text);
  const body = c.kind === "text" ? c.text : run(listId, text);
  if (!body) return false; // `/help` is shown by the panel, never sent
  try {
    await api.postListMessage(listId, body, c.kind === "text" ? "text" : "command");
    pingChat();
    await loadChat(listId);
    return true;
  } catch (e) {
    toast(e instanceof api.SocialError ? e.message : "Couldn't send that.");
    return c.kind !== "text"; // the command already ran; don't invite running it twice
  }
}
