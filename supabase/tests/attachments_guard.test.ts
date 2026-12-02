/* Migration 20261202020000. Run with `npm run test:server`. */
import { describe, expect, it } from "vitest";
import { admin, send, task, uid, user } from "./helpers";

const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

describe("note image upload binding", () => {
  it("uploads when the uploader sees a referencing task; refuses an account that sees none", async () => {
    const [a, b] = await Promise.all([user(), user()]);
    const file = `${uid()}.png`;
    await send(a.db, task(uid(), uid(), { description: `![](attachment:${file})` }));
    const up = (u: typeof a) => u.db.storage.from("attachments").upload(`notes/${file}`, png, { contentType: "image/png", upsert: false });
    expect((await up(b)).error).not.toBeNull();
    expect((await up(a)).error).toBeNull();
  });
});

describe("sync_rows task title shape", () => {
  it("refuses a non-string or over-long title, accepts a normal one", async () => {
    const a = await user();
    const id = uid();
    const put = (title: unknown) => admin().from("sync_rows").upsert({ owner_id: a.id, tbl: "tasks", id, data: { title }, version: 1 });
    expect((await put(5)).error?.message).toContain("bad_title");
    expect((await put("x".repeat(10001))).error?.message).toContain("bad_title");
    expect((await put("ok")).error).toBeNull();
  });
});
