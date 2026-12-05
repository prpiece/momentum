/*
 * Sign-in and account actions shared by the desktop Account page and the phone (PLAN D229).
 * Each returns the message to show; the apps only draw the forms.
 */
import { classifyVerifyError, pickProfile, type VerifyFailure } from "../../domain/sync";
import { deviceId, enableSync, setLocalState, signInSituation, signOut, state, wipeLocal, type SyncStatus } from "./engine";
import { clearPending, codeAgeMs, rememberSent } from "./signInMemory";
import { supabase } from "./supabase";

const HANDLE = /^[a-z0-9_]{3,20}$/;
export type Profile = { handle: string | null; display_name: string | null };
export type Device = { id: string; platform: string | null; last_seen: string };
/** `deletesAt`: set while a deletion is pending (D231), so the app can offer to keep the account. */
export type AccountInfo = { email: string | null; profile: Profile | null; devices: Device[]; me: string; deletesAt: Date | null };
const GRACE_MS = 7 * 86_400_000;

/** Emails a 6-digit code. Returns an error message, or null when sent. */
export async function sendCode(email: string): Promise<string | null> {
  const { error } = await supabase.auth.signInWithOtp({ email: email.trim(), options: { shouldCreateUser: true } });
  if (error) return `Couldn't send the code: ${error.message}`;
  await rememberSent(email.trim());
  return null;
}

const CODE_MESSAGE: Record<VerifyFailure, string> = {
  wrong: "That code isn't right. Check it and try again.",
  expired: "That code has expired. Send a new code.",
  other: "That code didn't work.",
};

export type OtherAccountChoice = "merge" | "wipe" | "cancel";

/**
 * Checks the code and answers the merge question (D118), then returns: the first sync runs on, and
 * `synced` resolves to its summary when it ends (it never rejects). When this device holds another
 * account's data, `addOtherData` asks whether to `"merge"`, `"wipe"` (backup kept), or `"cancel"`
 * (legacy boolean `true` maps to `"merge"`, `false` maps to `"cancel"` so Cancel/Escape never wipes).
 */
export async function verifyCode(
  email: string,
  code: string,
  addOtherData: () => Promise<OtherAccountChoice | boolean>,
): Promise<{ ok: boolean; message: string; reason?: VerifyFailure; synced?: Promise<string> }> {
  // A code works once: a second call while the first is still checking would only spend it (D381).
  if (verifying) return { ok: false, reason: "other", message: "Signing in…" };
  verifying = true;
  try {
    const { data, error } = await supabase.auth.verifyOtp({ email: email.trim(), token: code.trim(), type: "email" });
    if (error || !data.user) {
      const reason = error ? classifyVerifyError(error, await codeAgeMs()) : "other";
      return { ok: false, reason, message: reason === "other" && error ? `That code didn't work: ${error.message}` : CODE_MESSAGE[reason] };
    }
    const uid = data.user.id;
    const situation = await signInSituation(uid);
    if (situation === "otherAccount") {
      const raw = await addOtherData();
      const choice: OtherAccountChoice = raw === true ? "merge" : raw === false ? "cancel" : raw;
      if (choice === "cancel") {
        await supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
        return { ok: false, reason: "other", message: "Sign-in cancelled." };
      }
      if (choice === "wipe") await wipeLocal();
    }
    await clearPending();
    const synced = enableSync(uid, situation === "resume" ? "resume" : "fresh").then(
      ({ counts }) => {
        const total = Object.values(counts).reduce((a, b) => a + (b ?? 0), 0);
        return situation === "resume" ? "Sync is back on." : `Added ${counts.tasks ?? 0} tasks, ${counts.lists ?? 0} lists and ${counts.habits ?? 0} habits (${total} items) to your account.`;
      },
      (err) => {
        console.error(err);
        return `Sync failed: ${err instanceof Error ? err.message : String(err)}`;
      },
    );
    return { ok: true, message: "Signed in.", synced };
  } catch (err) {
    console.error(err);
    return { ok: false, reason: "other", message: `Sign-in failed: ${err instanceof Error ? err.message : String(err)}` };
  } finally {
    verifying = false;
  }
}
let verifying = false;

/** The profile is cached in sync_state so an offline start keeps the handle instead of asking for one again. */
const cacheProfile = (account: string, p: Profile) => setLocalState("profile", JSON.stringify({ account, ...p })).catch(console.error);
async function cachedProfile(account: string): Promise<Profile | null> {
  try {
    const c = JSON.parse((await state("profile")) ?? "null") as (Profile & { account?: string }) | null;
    return c?.account === account ? { handle: c.handle ?? null, display_name: c.display_name ?? null } : null;
  } catch {
    return null;
  }
}

/** The signed-in person's name for the sidebar: display name, else @handle, else the email's local part. */
/** A uuid or long random token is an id, not a name: never show one (D394). */
const isIdLike = (v: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(v) || /^[\w-]{20,}$/.test(v) || /^[0-9a-f]{12,}$/i.test(v);
const nameOf = (p: Profile | null, email: string | null | undefined) =>
  [p?.display_name?.trim(), p?.handle ? `@${p.handle}` : "", email?.split("@")[0]].find((v) => v && !isIdLike(v)) || null;

/** Calls `onName` with the cached name at once, then the server's when it answers (offline keeps the cached one). */
export async function accountName(account: string, onName: (name: string) => void): Promise<void> {
  const cached = nameOf(await cachedProfile(account), null);
  if (cached) onName(cached);
  try {
    const [{ data: session }, { data: p, error }] = await Promise.all([
      supabase.auth.getSession(),
      supabase.from("profiles").select("handle, display_name").eq("id", account).maybeSingle(),
    ]);
    if (!error && p) void cacheProfile(account, p as Profile);
    const name = nameOf(error ? null : (p as Profile | null), session.session?.user.email);
    if (name) onName(name);
  } catch (err) {
    console.error("Couldn't load the account name", err);
  }
}

/** `profile` is null when it couldn't be fetched and nothing is cached: unknown, not empty. */
export async function loadAccount(account: string): Promise<AccountInfo> {
  const [{ data: user }, { data: p, error: pErr }, { data: d }, { data: del }, me] = await Promise.all([
    supabase.auth.getUser(),
    supabase.from("profiles").select("handle, display_name").eq("id", account).maybeSingle(),
    supabase.from("devices").select("id, platform, last_seen").order("last_seen", { ascending: false }),
    supabase.from("account_deletions").select("requested_at").eq("owner_id", account).maybeSingle(),
    deviceId(),
  ]);
  const profile = pickProfile(p as Profile | null, !!pErr, pErr ? await cachedProfile(account) : null);
  if (profile && !pErr) void cacheProfile(account, profile);
  const requested = (del as { requested_at: string } | null)?.requested_at;
  return {
    email: user.user?.email ?? null,
    profile,
    devices: (d as Device[] | null) ?? [],
    me,
    deletesAt: requested ? new Date(Date.parse(requested) + GRACE_MS) : null,
  };
}

/** Saves the first handle and display name. The input field strips a typed leading @. */
export async function saveHandle(account: string, handle: string, name: string): Promise<{ ok: true; profile: Profile } | { ok: false; message: string }> {
  const h = handle.trim().toLowerCase();
  if (!HANDLE.test(h)) return { ok: false, message: h.includes("@") ? "Leave out the @: use only letters, digits and _." : "A handle is 3–20 letters, digits or _." };
  const row = { id: account, handle: h, display_name: name.trim() || h };
  const { error } = await supabase.from("profiles").upsert(row);
  if (error) return { ok: false, message: /reserved/.test(error.message) ? "That handle is reserved." : /duplicate|unique/i.test(error.message) ? "That handle is taken." : error.message };
  void cacheProfile(account, row);
  return { ok: true, profile: { handle: row.handle, display_name: row.display_name } };
}

/**
 * Asks the server to delete the account in 7 days (D160, D231). Every device is signed out; this
 * one keeps its data, as after a normal sign-out. Signing in again within 7 days can cancel it.
 */
export async function deleteAccount(): Promise<{ ok: boolean; message: string }> {
  const { data, error } = await supabase.rpc("request_account_deletion");
  if (error || typeof data !== "string") return { ok: false, message: `Couldn't delete your account: ${error?.message ?? "unexpected reply"}` };
  await signOut("keep");
  const when = new Date(data).toLocaleDateString([], { day: "numeric", month: "long" });
  return { ok: true, message: `Your account and everything synced to it will be deleted on ${when}. Sign in before then to keep it. This device keeps its data.` };
}

/** Keeps the account: withdraws a pending deletion. Returns an error message, or null. */
export async function keepAccount(account: string): Promise<string | null> {
  const { error } = await supabase.from("account_deletions").delete().eq("owner_id", account);
  return error ? `Couldn't keep your account: ${error.message}` : null;
}

export function statusText(s: SyncStatus): string {
  switch (s.kind) {
    case "off":
      return "Sync is off.";
    case "syncing":
      return "Syncing…";
    case "offline":
      return "Offline. Changes sync when you're back online.";
    case "updateRequired":
      return "Update Momentum to keep syncing. Everything still works on this device.";
    case "error":
      return `Sync failed: ${s.message}`;
    case "idle":
      return s.at ? `Synced at ${new Date(s.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}.` : "Ready to sync.";
  }
}
