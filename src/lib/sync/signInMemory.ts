/*
 * What the phone remembers about signing in, in the device's secure store (not the synced database:
 * it is private to this device). The pending email and send time let a killed app return to the code step.
 * No store is plugged in on desktop, so there every call is a quiet no-op.
 */
import { CODE_LIFETIME_MS } from "../../domain/sync";
import type { SecretStore } from "./supabase";

type Saved = { email: string; consented: boolean; sentAt: number | null };
let store: SecretStore | null = null;
export const setSignInStore = (s: SecretStore) => void (store = s);

async function read(): Promise<Saved> {
  try {
    const raw = await store?.get();
    const s = raw ? (JSON.parse(raw) as Partial<Saved>) : {};
    return { email: typeof s.email === "string" ? s.email : "", consented: s.consented === true, sentAt: typeof s.sentAt === "number" ? s.sentAt : null };
  } catch (e) {
    console.error("Sign-in memory read failed", e); // start empty: the user retypes, nothing breaks
    return { email: "", consented: false, sentAt: null };
  }
}
const write = (s: Saved) => store?.set(JSON.stringify(s)).catch((e) => console.error("Sign-in memory write failed", e));

/** `pending`: a code was sent and is still valid. */
export async function loadSignIn() {
  const s = await read();
  return { email: s.email, consented: s.consented, pending: s.sentAt !== null && Date.now() - s.sentAt < CODE_LIFETIME_MS };
}
/** Milliseconds since the last code was sent, or null. */
export async function codeAgeMs(): Promise<number | null> {
  const { sentAt } = await read();
  return sentAt === null ? null : Date.now() - sentAt;
}
/** A code went out: sending needs the consent switch, so consent is on record too. */
export const rememberSent = (email: string) => write({ email, consented: true, sentAt: Date.now() });
/** Signed in: forget the pending code, keep the email and consent. */
export async function clearPending() {
  await write({ ...(await read()), sentAt: null });
}
