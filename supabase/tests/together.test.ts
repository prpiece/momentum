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
