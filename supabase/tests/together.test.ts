/*
 * Friends together (docs/specs/2026-12-04-friends-together.md): who may join a shared list's live channel (D401).
 * Run with `npm run test:server`.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { folder, invite, list, rpc, send, uid, user } from "./helpers";

/** Subscribes to a private channel and reports whether the server let it in. */
async function joins(db: SupabaseClient, topic: string): Promise<boolean> {
  const ch = db.channel(topic, { config: { private: true } });
  const ok = await new Promise<boolean>((resolve) => {
    const t = setTimeout(() => resolve(false), 8000);
    ch.subscribe((status) => {
      if (status === "SUBSCRIBED" || status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
        clearTimeout(t);
        resolve(status === "SUBSCRIBED");
      }
    });
  });
  await db.removeChannel(ch);
  return ok;
}

describe("live presence in shared lists (D401)", () => {
  it("lets members of a covering share in, and nobody else", async () => {
    const [o, v, stranger] = await Promise.all([user(), user(), user()]);
    const f = uid(), l = uid(), solo = uid();
    await send(o.db, folder(f), list(l, f), list(solo));
    await invite(o, await rpc<string>(o.db, "create_share", { p_kind: "folder", p_container: f }), v, "viewer");

    expect(await rpc(o.db, "list_channel_ok", { p_list: l })).toBe(true);
    expect(await rpc(v.db, "list_channel_ok", { p_list: l })).toBe(true);
    expect(await rpc(stranger.db, "list_channel_ok", { p_list: l })).toBe(false);
    // A private list has no channel, even for its owner.
    expect(await rpc(o.db, "list_channel_ok", { p_list: solo })).toBe(false);

    for (const db of [o.db, v.db, stranger.db]) await db.realtime.setAuth();
    expect(await joins(v.db, `list:${l}`)).toBe(true);
    expect(await joins(stranger.db, `list:${l}`)).toBe(false);
  }, 30_000);
});

describe("shared progress (D402)", () => {
  const stats = { tasks: { week: 5 }, focus: { weekMin: 90 }, streak: { current: 3, best: 7 } };

  it("stores and shows only the groups the owner opted into, to friends only", async () => {
    const [a, b, stranger] = await Promise.all([user(), user(), user()]);
    await rpc(a.db, "request_friend", { p_handle: b.handle });
    await rpc(b.db, "respond_friend", { p_account: a.id, p_accept: true });

    // Off by default: publishing keeps nothing.
    await rpc(a.db, "publish_stats", { p_data: stats });
    const seen = async () => {
      const r = await rpc<{ groups: string[]; data: unknown }>(b.db, "friend_stats", { p_friend: a.id });
      return { groups: r.groups, data: r.data };
    };
    expect(await seen()).toEqual({ groups: [], data: {} });

    expect((await a.db.from("profiles").update({ share_stats: ["tasks", "streak"] }).eq("id", a.id)).error).toBeNull();
    await rpc(a.db, "publish_stats", { p_data: { ...stats, extra: { secret: "x" } } });
    expect(await seen()).toEqual({ groups: ["tasks", "streak"], data: { tasks: { week: 5 }, streak: { current: 3, best: 7 } } });
    expect(await rpc(stranger.db, "friend_stats", { p_friend: a.id })).toBeNull();

    // Turning a group off hides it at once, before the next publish.
    await a.db.from("profiles").update({ share_stats: ["streak"] }).eq("id", a.id);
    expect(await seen()).toEqual({ groups: ["streak"], data: { streak: { current: 3, best: 7 } } });
    expect((await b.db.from("shared_stats").select("*")).data ?? []).toEqual([]);
    expect((await a.db.from("profiles").update({ share_stats: ["tasks", "everything"] }).eq("id", a.id)).error).not.toBeNull();
  }, 30_000);
});
