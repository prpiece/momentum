import { Dialog } from "../../components/ui/Dialog";

/** One side of a conflict: where it was edited, the value it has, and when. */
export type ConflictSide = { where: string; value: string; changed: string };

/**
 * "Changed on two devices" (mock 18): the same field was edited on both, so the person picks the one to keep. The other
 * stays in the task's history. Not wired to sync yet (sync resolves these by last write today); it is ready to be.
 */
export function ConflictDialog({ title, other, mine, onKeep, onClose }: { title: string; other: ConflictSide; mine: ConflictSide; onKeep: (which: "other" | "mine") => void; onClose: () => void }) {
  const side = (s: ConflictSide) => (
    <div className="flex flex-col gap-1.5 rounded-card border border-border p-3">
      <span className="text-[length:var(--fs-sm)] font-semibold text-muted">{s.where}</span>
      <span className="font-[650] tabular-nums">{s.value}</span>
      <span className="text-[length:var(--fs-sm)] tabular-nums text-muted">Changed {s.changed}</span>
    </div>
  );
  return (
    <Dialog label="Changed on two devices" onClose={onClose} width="max-w-[440px]" modal>
      <div className="flex flex-col gap-3.5 p-[18px]">
        <div className="flex flex-col gap-1">
          <h2 className="text-[16px] font-[650] tracking-[-0.01em]">{title} changed on your {other.where.toLowerCase()} too.</h2>
          <p className="text-fg-2">Pick the one to keep. The other is saved in its history.</p>
        </div>
        <div className="grid grid-cols-2 gap-2">
          {side(other)}
          {side(mine)}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <button type="button" className="btn btn-secondary" onClick={() => onKeep("other")}>
            Keep {other.where.toLowerCase()}’s
          </button>
          <button type="button" className="btn btn-secondary" onClick={() => onKeep("mine")}>
            Keep this one
          </button>
        </div>
      </div>
    </Dialog>
  );
}
