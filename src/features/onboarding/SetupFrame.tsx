import type { ReactNode } from "react";
import { Logo } from "../../components/Logo";

export const STEPS = 4;

/** The frame every setup step shares (mock 23–30): logo, progress bar and Skip on top; the question at the left; a preview panel at the right (hidden on a phone). */
export function SetupFrame({ step, onSkip, preview, previewLabel, children }: { step: number | null; onSkip: () => void; preview: ReactNode; previewLabel: string; children: ReactNode }) {
  return (
    <div className="fixed inset-0 z-[70] flex flex-col bg-surface text-fg" role="dialog" aria-modal="true" aria-label="Set up Momentum">
      <header className="flex h-16 shrink-0 items-center gap-6 border-b border-bg px-8 max-[719px]:h-14 max-[719px]:gap-4 max-[719px]:px-4">
        <div className="flex w-[200px] items-center gap-2 max-[719px]:w-auto">
          <Logo size={24} />
          <span className="text-[length:var(--fs-lg)] font-[650] tracking-[-0.01em] max-[719px]:hidden">Momentum</span>
        </div>
        <div role="progressbar" aria-label="Setup progress" aria-valuemin={1} aria-valuemax={STEPS} aria-valuenow={step ?? STEPS} className="mx-auto flex max-w-[360px] flex-1 gap-1.5">
          {Array.from({ length: STEPS }, (_, i) => (
            <span key={i} className={`h-1 flex-1 rounded-sm ${i < (step ?? STEPS) ? "bg-fg" : "bg-border"}`} />
          ))}
        </div>
        <div className="w-[200px] text-right max-[719px]:w-auto">
          <button type="button" onClick={onSkip} className="font-[550] text-fg-2 hover:text-fg focus-visible:outline-2 focus-visible:outline-accent-text">
            Skip<span className="max-[719px]:hidden"> setup</span>
          </button>
        </div>
      </header>
      <div className="flex min-h-0 flex-1">
        <section className="flex w-[540px] shrink-0 flex-col gap-[22px] overflow-y-auto px-14 py-11 max-[1099px]:w-[480px] max-[1099px]:px-10 max-[719px]:w-full max-[719px]:px-5 max-[719px]:py-6">{children}</section>
        <section aria-label={previewLabel} className="m-4 ml-0 flex min-w-0 flex-1 flex-col items-center justify-center gap-[18px] rounded-[20px] bg-bg p-8 max-[899px]:hidden">
          {preview}
        </section>
      </div>
    </div>
  );
}

/** "Step 1 of 4", the headline and the grey line under it. */
export function StepHead({ step, title, sub }: { step: number; title: string; sub: string }) {
  return (
    <div className="flex flex-col gap-2.5">
      <span className="text-[length:var(--fs-sm)] font-semibold text-muted">
        Step {step} of {STEPS}
      </span>
      <h1 className="text-[length:var(--fs-display)] font-[650] leading-[1.1] tracking-[-0.035em] max-[719px]:text-[length:var(--fs-title)]">{title}</h1>
      <p className="text-[length:var(--fs-lg)] leading-normal text-fg-2">{sub}</p>
    </div>
  );
}

/** The big blue action and the quiet text action under it. */
export const bigPrimary = "btn btn-primary h-[46px] w-full rounded-[12px] text-[length:var(--fs-lg)]";
export const bigQuiet = "btn btn-ghost h-10 w-full rounded-[12px] font-[550] text-fg-2";
