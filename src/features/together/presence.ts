/*
 * Live presence in a shared list (D401). While a shared list is open, the main window joins its private Realtime
 * channel, tracks the task open in the drawer (when it belongs to this list) and keeps the others' in this store.
 * The same channel carries the chat's "something changed" ping (D403). Session-only; nothing is stored.
 */
import { create } from "zustand";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { peersByTask, peersFrom } from "../../domain/presence";
import { supabase } from "../../lib/sync/supabase";
import { useData } from "../../stores/data";
import { useUi } from "../../stores/ui";

type Presence = { listId: string | null; peers: Record<string, string | null>; byTask: Record<string, string[]> };
const none: Presence = { listId: null, peers: {}, byTask: {} };
export const usePresence = create<Presence>(() => none);

let channel: RealtimeChannel | null = null;
const chatListeners = new Set<() => void>();

/** Joins a shared list's channel; returns the leave function. One list at a time (the view that's open). */
export function joinList(listId: string, me: string): () => void {
  const current = () => {
    const id = useUi.getState().drawer?.id;
    return id && useData.getState().tasks[id]?.listId === listId ? id : null;
  };
  let subscribed = false;
  const ch = supabase.channel(`list:${listId}`, { config: { private: true, presence: { key: me } } });
  ch.on("presence", { event: "sync" }, () => {
    const peers = peersFrom(ch.presenceState(), me);
    usePresence.setState({ listId, peers, byTask: peersByTask(peers) });
  })
    .on("broadcast", { event: "chat" }, () => chatListeners.forEach((f) => f()))
    .subscribe((status) => {
      subscribed = status === "SUBSCRIBED";
      if (subscribed) void ch.track({ taskId: current() });
    });
  channel = ch;
  const unsub = useUi.subscribe((s, p) => {
    if (subscribed && s.drawer?.id !== p.drawer?.id) void ch.track({ taskId: current() });
  });
  return () => {
    unsub();
    void supabase.removeChannel(ch);
    if (channel === ch) {
      channel = null;
      usePresence.setState(none);
    }
  };
}

/** Tells the others in the list that the chat changed (a message, or chat turned on or off). */
export const pingChat = () => void channel?.send({ type: "broadcast", event: "chat", payload: {} });
export function onChatPing(fn: () => void): () => void {
  chatListeners.add(fn);
  return () => void chatListeners.delete(fn);
}
