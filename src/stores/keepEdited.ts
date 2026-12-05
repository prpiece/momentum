export type KeepEdited = <T>(loaded: Record<string, T>, then: Record<string, T>, now: Record<string, T>) => Record<string, T>;

/**
 * Runs calls of `fn` one after another. Overlapping hydrates would otherwise see each other's `set` as an edit made during
 * their read and keep the older values; a queued one starts (and takes its "then" snapshot) only after the previous has set.
 * Each store gets its own `keep` counter so edits in one store never trigger redundant hydrates in others.
 */
export function serially<A extends unknown[]>(fn: (keep: KeepEdited, ...args: A) => Promise<void>): (...args: A) => Promise<void> {
  let tail: Promise<void> = Promise.resolve();
  const call = (...args: A): Promise<void> => {
    const run = tail.then(async () => {
      let kept = false;
      const keep: KeepEdited = (loaded, then, now) => {
        for (const id of new Set([...Object.keys(then), ...Object.keys(now)])) {
          if (now[id] === then[id]) continue;
          kept = true;
          if (id in now) loaded[id] = now[id];
          else delete loaded[id];
        }
        return loaded;
      };
      await fn(keep, ...args);
      // Kept rows may now differ from SQLite's merged row (a pull's per-field merge): re-read once, behind the pending writes (R2).
      if (kept) void call(...args).catch(() => undefined);
    });
    tail = run.catch(() => undefined); // a failed hydrate rejects to its own caller only
    return run;
  };
  return call;
}
