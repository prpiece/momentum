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
import type { Task } from "../../domain/types";
import { useSync } from "../../lib/sync/engine";
import * as api from "../../lib/sync/social";
import { mayEdit, updateTask, useData } from "../../stores/data";
import { peopleOf } from "../../stores/members";
import { createFromText } from "../../stores/quickAddSubmit";
import { toast } from "../../stores/toast";
import { toggleDone } from "../tasks/actions";
import { onChatPing, pingChat } from "./presence";

type Chat = { listId: string | null; chat: api.ListChat | null; open: boolean };
export const useChat = create<Chat>(() => ({ listId: null, chat: null, open: false }));

export async function loadChat(listId: string): Promise<void> {
  const chat = await api.listChat(listId).catch(() => null);
  if (useChat.getState().listId === listId) useChat.setState({ chat });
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

export const setChatOpen = (open: boolean) => useChat.setState({ open });

export async function setChatOn(listId: string, on: boolean): Promise<void> {
  try {
    await api.setListChat(listId, on);
    pingChat();
    await loadChat(listId);
  } catch (e) {
    toast(e instanceof api.SocialError ? e.message : "Couldn't change the chat.");
  }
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
