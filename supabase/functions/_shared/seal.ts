const enc = new TextEncoder();
const dec = new TextDecoder();
const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function aesKey(keyB64: string | undefined): Promise<CryptoKey> {
  const raw = keyB64 ? unb64(keyB64) : new Uint8Array();
  if (raw.length !== 32) throw new Error("the token key must be 32 random bytes, base64");
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
}

/** AES-GCM with the account id as associated data, so a sealed token only opens for its own account. */
export async function seal(keyB64: string | undefined, plain: string, account: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: enc.encode(account) }, await aesKey(keyB64), enc.encode(plain));
  return b64(new Uint8Array([...iv, ...new Uint8Array(ct)]));
}

export async function unseal(keyB64: string | undefined, sealed: string, account: string): Promise<string> {
  const all = unb64(sealed);
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: all.slice(0, 12), additionalData: enc.encode(account) }, await aesKey(keyB64), all.slice(12));
  return dec.decode(pt);
}
