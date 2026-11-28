import type { ReactNode } from "react";
import { Switch } from "../../components/ui/Switch";

/** One settings row: the label, then its control. */
export function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-h-[60px] flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <span className="font-medium">{label}</span>
      {children}
    </div>
  );
}

export function Toggle({ checked, onChange, text }: { checked: boolean; onChange: (v: boolean) => void; text: string }) {
  return (
    <span className="flex items-center gap-2.5 text-[length:var(--fs-sm)] text-muted">
      {text}
      <Switch checked={checked} onChange={onChange} label={text} />
    </span>
  );
}
