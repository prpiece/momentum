import { Plus } from "lucide-react";
import { type ReactNode } from "react";
import { Popover, useMenu } from "../../components/ui/Popover";

/**
 * One property box (v2): a grey label and the value, which opens its editor in a popover; focus returns to
 * the button on close. An unset property reads "Add" in grey. `hint` is the small grey note after the value.
 */
/** The box and label of one property; the drawer lays them out two to a row when it is wide enough. */
export const PROP_BOX = "flex min-h-11 items-center gap-2 rounded-control border border-border px-3 py-1";
export const PROP_LABEL = "w-[84px] shrink-0 text-[length:var(--fs-sm)] text-muted";

export function Prop({ label, text, value, hint, disabled, children }: { label: string; text: string; value: ReactNode; hint?: ReactNode; disabled?: boolean; children: (close: () => void) => ReactNode }) {
  const m = useMenu();
  const close = () => (m.close(), m.anchor.current?.focus());
  return (
    <div className={PROP_BOX}>
      <dt className={PROP_LABEL}>{label}</dt>
      <dd className="m-0 min-w-0 flex-1">
        {disabled ? (
          <div aria-label={`${label}: ${text}`} className="-ml-2 flex min-h-8 w-fit max-w-full items-center gap-2 px-2 text-left text-[length:var(--fs-base)] [&>svg]:shrink-0">
            {value ? <span className="inline-flex min-w-0 items-center gap-2 font-medium">{value}</span> : <span className="text-muted">None</span>}
            {hint && <span className="min-w-0 text-[length:var(--fs-xs)] text-muted">{hint}</span>}
          </div>
        ) : (
          <>
            <button
              ref={m.anchor}
              type="button"
              aria-label={`${label}: ${text}`}
              aria-haspopup="dialog"
              aria-expanded={m.open}
              onClick={m.toggle}
              className="-ml-2 flex min-h-8 w-fit max-w-full items-center gap-2 rounded-control px-2 text-left text-[length:var(--fs-base)] hover:bg-surface-2 max-[719px]:min-h-[var(--touch)] [&>svg]:shrink-0"
            >
              {value ? <span className="inline-flex min-w-0 items-center gap-2 font-medium">{value}</span> : <span className="inline-flex items-center gap-1 text-muted"><Plus size={14} strokeWidth={1.75} />Add</span>}
              {hint && <span className="min-w-0 text-[length:var(--fs-xs)] text-muted">{hint}</span>}
            </button>
            {m.open && (
              <Popover anchor={m.anchor} onClose={close}>
                {children(close)}
              </Popover>
            )}
          </>
        )}
      </dd>
    </div>
  );
}
