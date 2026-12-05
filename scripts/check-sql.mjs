// Fails when a SQL template literal in src/ or mobile/src/ interpolates anything not in ALLOWED.
// User values must be bound parameters ($1 / ?), never `${}`. Only identifiers and placeholder lists built from
// code constants or the local schema are fine. To allow a new one, add its exact expression text to ALLOWED
// below (whitespace-insensitive, quotes as in the source) after confirming it never holds user or remote text.
import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";

const ALLOWED = [
  "t", "tbl", "table", "c", "i + 1", "i + 2", "i + from", "op.tbl", "rowId", "local", "queued", "marks", "match",
  'pairs.join(", ")', 'cols.join(", ")', 'key.join(", ")', 'guards.join(" AND ")', "where(op.key)", "p(c)", 'p("task_id")',
  'tbl === "lists" ? "list_id" : "parent_id"',
  'Object.keys(patch).map((c, i) => `${c} = $${i + 2}`).join(", ")',
  'cols.map((_, i) => `$${i + 1}`).join(", ")',
  'rest.map((c) => `${c} = excluded.${c}`).join(", ")',
  'rest.map((c) => `${c} = ${p(c)}`).join(", ")',
  'cols.map(p).join(", ")',
  'Object.keys(key).map((c, i) => `${c} = $${i + from}`).join(" AND ")',
  'key.map((c) => `${c} = ${p(c)}`).join(" AND ")',
  'rest.length ? `UPDATE SET ${rest.map((c) => `${c} = excluded.${c}`).join(", ")}` : "NOTHING"',
];
const norm = (s) => s.replace(/\s+/g, " ").trim();
const allowed = new Set(ALLOWED.map(norm));
const SQL = /\b(SELECT\b[^]*\bFROM|INSERT INTO|UPDATE\s+\S+\s+SET|UPDATE SET|DELETE FROM|PRAGMA|VACUUM INTO)\b/i;

// End index (exclusive) of the template literal starting at s[i] === "`".
function endTpl(s, i) {
  for (i++; i < s.length && s[i] !== "`"; i++) {
    if (s[i] === "\\") i++;
    else if (s[i] === "$" && s[i + 1] === "{") i = endExpr(s, i + 2) - 1;
  }
  return i + 1;
}
// End index (exclusive) of a `${ ... }` body starting at s[i].
function endExpr(s, i) {
  for (let d = 1; i < s.length; ) {
    const ch = s[i];
    if (ch === "`") i = endTpl(s, i);
    else if (ch === '"' || ch === "'") { for (i++; i < s.length && s[i] !== ch; i++) if (s[i] === "\\") i++; i++; }
    else { if (ch === "{") d++; if (ch === "}" && --d === 0) return i + 1; i++; }
  }
  return i;
}

// Every template literal (nested ones too) as { text (with ${} placeholders), exprs }.
function templates(src, out = []) {
  for (let i = 0; i < src.length; ) {
    const ch = src[i];
    if (ch === "/" && src[i + 1] === "/") { const n = src.indexOf("\n", i); i = n < 0 ? src.length : n; }
    else if (ch === "/" && src[i + 1] === "*") { const n = src.indexOf("*/", i + 2); i = n < 0 ? src.length : n + 2; }
    else if (ch === '"' || ch === "'") { for (i++; i < src.length && src[i] !== ch && src[i] !== "\n"; i++) if (src[i] === "\\") i++; i++; }
    else if (ch === "`") {
      const exprs = [];
      let text = "";
      for (let j = i + 1; j < src.length && src[j] !== "`"; ) {
        if (src[j] === "\\") { text += src.slice(j, j + 2); j += 2; }
        else if (src[j] === "$" && src[j + 1] === "{") { const k = endExpr(src, j + 2); const e = src.slice(j + 2, k - 1); exprs.push(e); templates(e, out); text += "${}"; j = k; }
        else text += src[j++];
      }
      out.push({ text, exprs });
      i = endTpl(src, i);
    } else i++;
  }
  return out;
}

const files = execSync("git ls-files -z src mobile/src").toString().split("\0")
  .filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f) && !f.endsWith("migrations.ts"));
const hits = [];
for (const f of files) {
  let s;
  try { s = readFileSync(f, "utf8"); } catch { continue; } // deleted in the working tree
  for (const t of templates(s))
    if (t.exprs.length && SQL.test(t.text))
      for (const e of t.exprs) if (!allowed.has(norm(e))) hits.push(`${f}: \${${norm(e)}} in: ${norm(t.text).slice(0, 60)}`);
}
if (hits.length) {
  console.error("SQL built with interpolation (bind values as $1/?, or allow-list the expression in scripts/check-sql.mjs):\n" + hits.join("\n"));
  process.exit(1);
}
