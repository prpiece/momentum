import { attachmentRefs, imageType, isAttachmentName } from "../domain/attachments";
import { fetchAttachment, readAttachment } from "./appFiles";

/** What `get` adds: each image the notes reference, or why it was left out (D363). */
export type Attachment = { name: string; mimeType: string; data: string } | { name: string; skipped: "missing" | "too_large" | "over_limit" | "unsupported" | "offline" };
// The caps are on the base64 text, which is what an MCP client receives and measures.
const MAX_IMAGES = 4;
const MAX_EACH = 5 * 1024 * 1024;
const MAX_TOTAL = 8 * 1024 * 1024;
/** Downloads stop after this, so the reply beats the bridge's 10 s REPLY_TIMEOUT (src-tauri/src/agent.rs). */
const DOWNLOAD_MS = 6000;

async function base64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export async function attachmentsOf(notes: string[]): Promise<Attachment[]> {
  const deadline = Date.now() + DOWNLOAD_MS;
  const out: Attachment[] = [];
  let count = 0;
  let total = 0;
  for (const name of attachmentRefs(notes)) {
    if (!isAttachmentName(name)) continue; // note text is untrusted: only this shape becomes a path
    const mimeType = imageType(name);
    if (!mimeType) out.push({ name, skipped: "unsupported" });
    else if (count >= MAX_IMAGES) out.push({ name, skipped: "over_limit" });
    else {
      let blob = await readAttachment(name);
      if (!blob) {
        const left = deadline - Date.now();
        let timer: ReturnType<typeof setTimeout> | undefined;
        const late = new Promise<"late">((ok) => (timer = setTimeout(() => ok("late"), left)));
        // Offline or out of time: fetchAttachment can't tell "not on the server" from "no network", so don't ask it.
        const got = globalThis.navigator?.onLine === false || left <= 0 ? "late" : await Promise.race([fetchAttachment(name), late]);
        clearTimeout(timer);
        if (got === "late") {
          out.push({ name, skipped: "offline" });
          continue;
        }
        blob = got ? await readAttachment(name) : null;
      }
      const size = blob ? Math.ceil(blob.size / 3) * 4 : 0;
      if (!blob) out.push({ name, skipped: "missing" });
      else if (size > MAX_EACH) out.push({ name, skipped: "too_large" });
      else if (total + size > MAX_TOTAL) out.push({ name, skipped: "over_limit" });
      else {
        out.push({ name, mimeType, data: await base64(blob) });
        count++;
        total += size;
      }
    }
  }
  return out;
}
