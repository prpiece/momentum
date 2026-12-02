/* Global-shortcut rules: which accelerators are allowed and which are already taken. Pure. */
/** Keys a global shortcut must never take: copy, paste, close, reload and the like, in any app. */
const SYSTEM_SHORTCUTS = new Set(["CommandOrControl+Shift+I", "CommandOrControl+Shift+J", "CommandOrControl+Shift+C", "CommandOrControl+Shift+T", "CommandOrControl+Shift+N", "CommandOrControl+Shift+Z"]);

/** Why a recorded accelerator can't be a global shortcut, or null when it can. Ctrl or ⌘ plus Shift or Alt keeps clear of the common single-modifier keys (Ctrl C, Alt F4 and so on). */
export function shortcutProblem(accel: string): string | null {
  const mods = accel.split("+").slice(0, -1);
  if (!mods.includes("CommandOrControl") || !(mods.includes("Shift") || mods.includes("Alt"))) return "Use Ctrl or ⌘ with Shift or Alt. Plain Ctrl keys clash with copy, paste and close.";
  if (SYSTEM_SHORTCUTS.has(accel)) return "That shortcut is used by the browser or system. Pick another.";
  return null;
}

const SHORTCUT_USE = { quickAddShortcut: "already opens quick add", voiceShortcut: "is already push-to-talk", miniShortcut: "already opens the mini window" };

export type ShortcutKey = keyof typeof SHORTCUT_USE;

/** Runs the bind jobs in order, then retries the failed ones once, so a shortcut waiting for another to let go of its accelerator still binds. Returns the indexes that still failed. */
export async function bindAll(jobs: (() => Promise<boolean>)[]): Promise<number[]> {
  const failed: number[] = [];
  for (const [i, job] of jobs.entries()) if (!(await job())) failed.push(i);
  const still: number[] = [];
  for (const i of failed) if (!(await jobs[i]())) still.push(i);
  return still;
}

/** Why `accel` can't be assigned to `which`: another global shortcut already has it. Null when it is free. */
export function shortcutTaken(accel: string, which: ShortcutKey, current: Record<ShortcutKey, string>): string | null {
  for (const k of Object.keys(SHORTCUT_USE) as ShortcutKey[]) if (k !== which && current[k] === accel) return `That shortcut ${SHORTCUT_USE[k]}.`;
  return null;
}
