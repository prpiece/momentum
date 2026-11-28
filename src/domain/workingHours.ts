import type { HourRange } from "./autoPlan";

const RANGE = /^([01]?\d|2[0-3]):([0-5]\d)\s*[-–]\s*([01]?\d|2[0-3]):([0-5]\d)$/;
const pad = (h: string) => h.padStart(2, "0");

/** `09:00-12:00, 13:00-17:00`; empty for a day off. */
export const formatRanges = (ranges: readonly HourRange[]): string => ranges.map((r) => `${r.start}-${r.end}`).join(", ");

/** The text a user typed for one day, or null when any part isn't `HH:mm-HH:mm` (a range may cross midnight, not be empty; at most 8). */
export function parseRanges(text: string): HourRange[] | null {
  const parts = text.split(/[,;]/).map((p) => p.trim()).filter(Boolean);
  if (parts.length > 8) return null;
  const out: HourRange[] = [];
  for (const p of parts) {
    const m = RANGE.exec(p);
    if (!m) return null;
    const range = { start: `${pad(m[1])}:${m[2]}`, end: `${pad(m[3])}:${m[4]}` };
    if (range.start === range.end) return null;
    out.push(range);
  }
  return out;
}
