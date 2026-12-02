import { Plus } from "lucide-react";
import { type ReactNode } from "react";
import { Popover, useMenu } from "../../components/ui/Popover";

/**
 * One property row (v2, mock 10): a grey label and the value, which opens its editor in a popover; focus returns to
 * the button on close. An unset property reads "Add" in grey. `hint` is the small grey note after the value.
 */
export function Prop({ label, text, value, hint, children }: { label: string; text: string; value: ReactNode; hint?: ReactNode; children: (close: () => void) => ReactNode }) {
  const m = useMenu();
  const close = () => (m.close(), m.anchor.current?.focus());
  return (
    <>
      <dt className="text-[length:var(--fs-sm)] text-muted">{label}</dt>
      <dd className="m-0">
        <button
          ref={m.anchor}
          type="button"
          aria-label={`${label}: ${text}`}
          aria-haspopup="dialog"
          aria-expanded={m.open}
          onClick={m.toggle}
          className="flex min-h-8 w-fit max-w-full items-center gap-2 rounded-control px-2 text-left text-[length:var(--fs-base)] hover:bg-surface-2 max-[719px]:min-h-[var(--touch)] [&>svg]:shrink-0"
        >
          {value ? <span className="inline-flex min-w-0 items-center gap-2 font-medium">{value}</span> : <span className="inline-flex items-center gap-1 text-muted"><Plus size={14} strokeWidth={1.75} />Add</span>}
          {hint && <span className="min-w-0 text-[length:var(--fs-xs)] text-muted">{hint}</span>}
        </button>
        {m.open && (
          <Popover anchor={m.anchor} onClose={close}>
            {children(close)}
          </Popover>
        )}
      </dd>
    </>
  );
}
