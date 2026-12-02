// Fails when a git-tracked file holds a Supabase service_role JWT, a private key block, or a TAURI_SIGNING_PRIVATE_KEY value.
import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";

const files = execSync("git ls-files -z", { maxBuffer: 1 << 26 }).toString().split("\0").filter(Boolean);
const JWT = /eyJ[\w-]{8,}\.(eyJ[\w-]{8,})\.[\w-]+/g;
const KEY = /-----BEGIN [A-Z ]*PRIVATE KEY-----/;
const SIGN = /TAURI_SIGNING_PRIVATE_KEY\s*=\s*["']?[^\s"'$]/;
const hits = [];
for (const f of files) {
  if (/\.(png|jpe?g|gif|ico|icns|woff2?|ttf|zip|gz|onnx|bin|wasm)$/i.test(f) || f === "scripts/check-secrets.mjs") continue;
  let s;
  try {
    s = readFileSync(f, "latin1");
  } catch {
    continue; // deleted in the working tree
  }
  if (KEY.test(s)) hits.push(`${f}: private key block`);
  if (SIGN.test(s)) hits.push(`${f}: TAURI_SIGNING_PRIVATE_KEY value`);
  for (const m of s.matchAll(JWT)) {
    try {
      if (JSON.parse(Buffer.from(m[1], "base64url").toString()).role === "service_role") hits.push(`${f}: service_role JWT`);
    } catch {}
  }
}
if (hits.length) {
  console.error("Secrets in tracked files:\n" + hits.join("\n"));
  process.exit(1);
}
