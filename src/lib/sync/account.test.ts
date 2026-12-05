/* Sign-in (mobile-sign-in spec, part 1): the shared sign-in functions with the server and engine faked. */
import { beforeEach, describe, expect, it, vi } from "vitest";

const f = vi.hoisted(() => ({
  verifyOtp: vi.fn(),
  signInWithOtp: vi.fn(async () => ({ error: null })),
  signOutAuth: vi.fn(async () => ({ error: null })),
  situation: "fresh" as "fresh" | "resume" | "otherAccount",
  release: null as null | (() => void),
  enableSync: vi.fn(),
  wipeLocal: vi.fn(async () => undefined),
}));
vi.mock("./supabase", () => ({ supabase: { auth: { verifyOtp: f.verifyOtp, signInWithOtp: f.signInWithOtp, signOut: f.signOutAuth } } }));
vi.mock("./engine", () => ({
  deviceId: async () => "d",
  setLocalState: async () => undefined,
  state: async () => null,
  signOut: async () => undefined,
  signInSituation: async () => f.situation,
  wipeLocal: f.wipeLocal,
  enableSync: f.enableSync,
}));

const { sendCode, verifyCode } = await import("./account");
const { setSignInStore, loadSignIn } = await import("./signInMemory");

const kv = new Map<string, string>();
let readFails = false;
beforeEach(() => {
  kv.clear();
  readFails = false;
  f.situation = "fresh";
  f.verifyOtp.mockClear();
  f.verifyOtp.mockResolvedValue({ data: { user: { id: "A" } }, error: null });
  f.enableSync.mockImplementation(() => new Promise((res) => (f.release = () => res({ counts: { tasks: 3, lists: 1, habits: 2 } }))));
  setSignInStore({
    get: async () => {
      if (readFails) throw new Error("keystore");
      return kv.get("k") ?? null;
    },
    set: async (v) => void kv.set("k", v),
    delete: async () => void kv.delete("k"),
  });
});

const noMerge = async () => true;

describe("verifyCode", () => {
  it("returns once verified, before the first sync ends, then reports the summary", async () => {
    const r = await verifyCode("a@b.c", "123456", noMerge);
    expect(r.ok).toBe(true);
    expect(r.message).toBe("Signed in.");
    expect(f.enableSync).toHaveBeenCalledWith("A", "fresh");
    f.release!();
    await expect(r.synced).resolves.toBe("Added 3 tasks, 1 lists and 2 habits (6 items) to your account.");
  });
  it("refuses a second tap while the first is still checking, so the code is spent once", async () => {
    let answer!: (v: boolean) => void;
    f.situation = "otherAccount";
    const first = verifyCode("a@b.c", "123456", () => new Promise<boolean>((r) => (answer = r)));
    await vi.waitFor(() => expect(f.verifyOtp).toHaveBeenCalledTimes(1));
    await new Promise((r) => setTimeout(r, 0));
    expect(await verifyCode("a@b.c", "123456", noMerge)).toMatchObject({ ok: false });
    expect(f.verifyOtp).toHaveBeenCalledTimes(1);
    answer(true);
    expect((await first).ok).toBe(true);
  });
  it("says sync is back on for the same account", async () => {
    f.situation = "resume";
    const r = await verifyCode("a@b.c", "123456", noMerge);
    f.release!();
    await expect(r.synced).resolves.toBe("Sync is back on.");
  });
  it("asks the merge question before returning, removes data only on explicit wipe, and aborts on cancel", async () => {
    f.situation = "otherAccount";
    f.wipeLocal.mockClear();
    f.signOutAuth.mockClear();
    const cancel = await verifyCode("a@b.c", "123456", async () => "cancel");
    expect(cancel.ok).toBe(false);
    expect(f.wipeLocal).not.toHaveBeenCalled();
    expect(f.signOutAuth).toHaveBeenCalled();

    const ask = vi.fn(async () => "wipe" as const);
    const wiped = await verifyCode("a@b.c", "123456", ask);
    expect(ask).toHaveBeenCalled();
    expect(wiped.ok).toBe(true);
    expect(f.wipeLocal).toHaveBeenCalledTimes(1);
  });
  it("reports a failed first sync as a message, not a rejection", async () => {
    f.enableSync.mockRejectedValue(new Error("boom"));
    const r = await verifyCode("a@b.c", "123456", noMerge);
    await expect(r.synced).resolves.toMatch(/boom/);
  });
  it("gives wrong and expired codes separate results", async () => {
    f.verifyOtp.mockResolvedValue({ data: { user: null }, error: { message: "OTP expired", code: "otp_expired", status: 403 } });
    expect(await verifyCode("a@b.c", "123456", noMerge)).toMatchObject({ ok: false, reason: "expired", message: "That code has expired. Send a new code." });
    f.verifyOtp.mockResolvedValue({ data: { user: null }, error: { message: "Invalid token", status: 422 } });
    expect(await verifyCode("a@b.c", "123456", noMerge)).toMatchObject({ ok: false, reason: "wrong", message: "That code isn't right. Check it and try again." });
  });
  it("settles an ambiguous server error by how long ago the code was sent", async () => {
    await sendCode("a@b.c");
    f.verifyOtp.mockResolvedValue({ data: { user: null }, error: { message: "Token has expired or is invalid", code: "otp_expired", status: 403 } });
    expect((await verifyCode("a@b.c", "123456", noMerge)).reason).toBe("wrong");
    vi.useFakeTimers();
    vi.setSystemTime(Date.now() + 11 * 60_000);
    expect((await verifyCode("a@b.c", "123456", noMerge)).reason).toBe("expired");
    vi.useRealTimers();
  });
});

describe("pending sign-in", () => {
  it("survives a restart while the code is valid, and remembers the email and consent", async () => {
    await sendCode(" a@b.c ");
    expect(await loadSignIn()).toMatchObject({ email: "a@b.c", consented: true, pending: true });
  });
  it("is no longer pending after 10 minutes or once signed in", async () => {
    await sendCode("a@b.c");
    vi.useFakeTimers();
    vi.setSystemTime(Date.now() + 10 * 60_000 + 1);
    expect((await loadSignIn()).pending).toBe(false);
    vi.useRealTimers();
    await verifyCode("a@b.c", "123456", noMerge);
    expect(await loadSignIn()).toMatchObject({ email: "a@b.c", consented: true, pending: false });
  });
  it("starts empty when the store can't be read", async () => {
    await sendCode("a@b.c");
    readFails = true;
    expect(await loadSignIn()).toEqual({ email: "", consented: false, pending: false });
  });
  it("saves nothing when sending fails", async () => {
    f.signInWithOtp.mockResolvedValueOnce({ error: { message: "rate" } } as never);
    expect(await sendCode("a@b.c")).toMatch(/rate/);
    expect((await loadSignIn()).pending).toBe(false);
  });
});
