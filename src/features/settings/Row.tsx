import type { ReactNode } from "react";
import { Switch } from "../../components/ui/Switch";

/** One settings row (mock 31): a bold label with an optional grey line under it, and its control at the right. */
export function Row({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="flex min-h-[60px] flex-wrap items-center justify-between gap-x-6 gap-y-2">
      <div className="flex min-w-0 flex-col gap-[3px]">
        <span className="font-semibold">{label}</span>
        {hint && <span className="text-[length:var(--fs-sm)] text-fg-2">{hint}</span>}
      </div>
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
