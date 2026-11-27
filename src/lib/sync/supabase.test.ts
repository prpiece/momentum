/* Spec story 20: a refresh token that can't be read is "try later", never a sign-out. */
import { describe, expect, it, vi } from "vitest";

const { refreshSession } = vi.hoisted(() => ({ refreshSession: vi.fn() }));
vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({ auth: { onAuthStateChange: () => undefined, refreshSession } }),
}));

const { configureSync, restoreSession } = await import("./supabase");

describe("restoreSession", () => {
  it("returns offline and keeps the token when the secure store can't be read", async () => {
    const del = vi.fn(async () => undefined);
    configureSync("http://x", "k", { get: async () => Promise.reject(new Error("keystore locked")), set: async () => undefined, delete: del });
    expect(await restoreSession()).toBe("offline");
    expect(del).not.toHaveBeenCalled();
    expect(refreshSession).not.toHaveBeenCalled();
  });
});
