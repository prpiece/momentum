import { ArrowLeft, ArrowRight, Check, X } from "lucide-react";
import { type CSSProperties, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Logo } from "../../components/Logo";
import type { ViewId } from "../../domain/types";
import { useSettings } from "../../stores/settings";
import { useAppVersion } from "../../lib/updater";
import { go, useUi } from "../../stores/ui";
import { lockScroll } from "../../lib/scrollLock";
import { STEPS } from "./TourSteps";

export const openTour = () => useUi.setState({ tourOpen: true });

type Box = { top: number; left: number; width: number; height: number };
const PAD = 6;
const CARD_W = 352;
const GAP = 14;

/** Where the step's target is on screen, padded. A `display: contents` wrapper measures its first child. */
function measure(target: string | undefined): Box | null {
  if (!target) return null;
  const el = document.querySelector(target === "main" ? "main" : `[data-tour="${target}"]`);
  const box = el && (el.getBoundingClientRect().width ? el : el.firstElementChild);
  if (!box) return null;
  const r = box.getBoundingClientRect();
  if (!r.width || !r.height) return null;
  // Padded, but kept inside the window so the outline never runs off an edge.
  const top = Math.max(4, r.top - PAD);
  const left = Math.max(4, r.left - PAD);
  return { top, left, width: Math.min(window.innerWidth - 4, r.right + PAD) - left, height: Math.min(window.innerHeight - 4, r.bottom + PAD) - top };
}

/** Beside the spotlight where there's room, else below or above it, else over its bottom edge. */
function place(b: Box | null, cardH: number): CSSProperties {
  const W = window.innerWidth;
  const H = window.innerHeight;
  const cw = Math.min(CARD_W, W - 24);
  const clampTop = (t: number) => Math.max(12, Math.min(t, H - cardH - 12));
  const clampLeft = (l: number) => Math.max(12, Math.min(l, W - cw - 12));
  if (!b) return { top: clampTop((H - cardH) / 2), left: clampLeft((W - cw) / 2) };
  if (b.left + b.width + GAP + cw < W - 12) return { top: clampTop(b.top), left: b.left + b.width + GAP };
  if (b.left - GAP - cw > 12) return { top: clampTop(b.top), left: b.left - GAP - cw };
  if (b.top + b.height + GAP + cardH < H - 12) return { top: b.top + b.height + GAP, left: clampLeft(b.left) };
  if (b.top - GAP - cardH > 12) return { top: b.top - GAP - cardH, left: clampLeft(b.left) };
  return { top: clampTop(b.top + b.height - cardH - 24), left: clampLeft(b.left + b.width - cw - 24) };
}

/** The hole in the click-blocker: everything but the spotlight (evenodd), so interactive steps can be used. */
const holePath = (b: Box) =>
  `path(evenodd, "M0 0H${window.innerWidth}V${window.innerHeight}H0Z M${b.left} ${b.top}h${b.width}v${b.height}h${-b.width}Z")`;

/**
 * The short guided tour, run from the palette's "Take the tour" (first run is the four setup steps, features/onboarding).
 * Dims the app, spotlights one part at a time and explains it in a card beside it. Skipping or finishing marks it seen.
 */
export function Tour() {
  const version = useAppVersion();
  const reopened = useUi((s) => s.tourOpen);
  const open = reopened;
  const [i, setI] = useState(0);
  const [box, setBox] = useState<Box | null>(null);
  const [cardH, setCardH] = useState(260);
  const card = useRef<HTMLDivElement>(null);
  const startView = useRef<ViewId | null>(null);
  const step = STEPS[i];
  const last = STEPS.length - 1;

  // The page behind stays put while the tour is up.
  useEffect(() => (open ? lockScroll() : undefined), [open]);

  // Remember where you were, to come back to it at the end.
  useEffect(() => {
    if (open) startView.current = useUi.getState().view;
  }, [open]);

  // Open the step's view, then follow its target as the page settles, scrolls or resizes.
  useEffect(() => {
    if (!open) return;
    if (step.view) go(step.view);
    let prev = "";
    const run = () => {
      const b = measure(step.target);
      const key = JSON.stringify(b);
      if (key !== prev) {
        prev = key;
        setBox(b);
      }
    };
    // Re-measure on events, not every frame: window resize, any scroll, the target changing size,
    // layout animations ending, and a few times while the new view mounts.
    const ro = new ResizeObserver(run);
    const watch = step.target && document.querySelector(step.target === "main" ? "main" : `[data-tour="${step.target}"]`);
    if (watch) ro.observe(watch);
    document.body && ro.observe(document.body);
    const settle = [0, 60, 150, 300, 600, 1200].map((ms) => window.setTimeout(run, ms));
    window.addEventListener("resize", run);
    window.addEventListener("scroll", run, true);
    window.addEventListener("transitionend", run, true);
    window.addEventListener("animationend", run, true);
    run();
    return () => {
      ro.disconnect();
      settle.forEach(clearTimeout);
      window.removeEventListener("resize", run);
      window.removeEventListener("scroll", run, true);
      window.removeEventListener("transitionend", run, true);
      window.removeEventListener("animationend", run, true);
    };
  }, [open, step]);

  useLayoutEffect(() => {
    if (card.current) setCardH(card.current.offsetHeight);
  }, [i, open, box]);

  // Focus the card so the keys work, except where the step invites typing in the app.
  useEffect(() => {
    if (open && !step.interactive) card.current?.querySelector<HTMLElement>("[data-primary]")?.focus();
  }, [open, step]);

  // Give focus back to whatever had it before the tour opened.
  useEffect(() => {
    if (!open) return;
    const from = document.activeElement as HTMLElement | null;
    return () => { if (from?.isConnected) from.focus(); };
  }, [open]);

  // Keys drive the tour wherever focus is (step 1 leaves it in the app's quick-add) (UI-12).
  const keyRef = useRef<(e: KeyboardEvent) => void>(undefined);
  useEffect(() => {
    if (!open) return;
    const h = (e: KeyboardEvent) => keyRef.current?.(e);
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [open]);

  if (!open) return null;

  const close = () => {
    const { settings, update } = useSettings.getState();
    // A new install has seen everything up to now, so nothing shows as "New:" until the next update.
    const gs = settings.gettingStarted;
    update({ onboarded: true, gettingStarted: gs.seenVersion || !version ? gs : { ...gs, seenVersion: version } });
    useUi.setState({ tourOpen: false });
    if (startView.current) go(startView.current);
    setI(0);
  };
  const to = (n: number) => n >= 0 && n <= last && setI(n);
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      if (e.defaultPrevented) return;
      const top = [...document.querySelectorAll("[role=dialog], [role=menu]")].pop();
      if (top && top !== card.current && !card.current?.contains(top)) return;
      return close();
    }
    // Tab stays in the card (aria-modal) except on steps that invite using the app behind the dim.
    if (e.key === "Tab" && !step.interactive && card.current) {
      const items = [...card.current.querySelectorAll<HTMLElement>("button:not([disabled]), [href], input:not([disabled]), [tabindex]:not([tabindex='-1'])")];
      const at = items.indexOf(document.activeElement as HTMLElement);
      const next = items[(at + (e.shiftKey ? -1 : 1) + items.length) % items.length];
      if (items.length) {
        e.preventDefault();
        (at < 0 && e.shiftKey ? items[items.length - 1] : next).focus();
      }
      return;
    }
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    if (e.key === "ArrowRight") to(i + 1);
    if (e.key === "ArrowLeft") to(i - 1);
  };
  keyRef.current = onKey;
  const ring: CSSProperties = box
    ? { top: box.top, left: box.left, width: box.width, height: box.height }
    : { top: window.innerHeight / 2, left: window.innerWidth / 2, width: 0, height: 0 };

  return (
    <div className="pointer-events-none fixed inset-0 z-[60]">
      {/* Blocks clicks outside the spotlight (and inside it unless the step is interactive). */}
      <div className="pointer-events-auto absolute inset-0" style={step.interactive && box ? { clipPath: holePath(box) } : undefined} onPointerDown={(e) => e.preventDefault()} />
      {/* The dim with a soft-edged hole, which glides from target to target. */}
      <div
        className="tour-ring pointer-events-none absolute rounded-card"
        style={{ ...ring, boxShadow: box ? "0 0 0 8px var(--surface), 0 0 0 9999px var(--scrim)" : "0 0 0 9999px var(--scrim)" }}
      />
      <div
        ref={card}
        key={i}
        role="dialog"
        aria-modal="true"
        aria-label={step.title}
        className="layer layer-raised tour-card anim-rise pointer-events-auto absolute flex max-w-[calc(100vw-24px)] flex-col gap-3 rounded-panel p-5"
        style={{ width: CARD_W, ...place(box, cardH) }}
      >
        <div className="flex items-start gap-3">
          {i === 0 && <Logo size={36} />}
          <div className="min-w-0 flex-1">
            <div className="t-label text-muted">{i === 0 ? "Quick tour" : `${i} of ${last}`}</div>
            <h2 className="t-heading">{step.title}</h2>
          </div>
          <button type="button" onClick={close} aria-label="Skip the tour" title="Skip the tour" className="-mr-1.5 -mt-1 btn btn-ghost btn-sm icon-btn text-muted">
            <X size={16} strokeWidth={1.75} />
          </button>
        </div>
        <div className="space-y-2.5 text-fg-2">{step.body}</div>
        {/* Step dots, as in the mock. */}
        <div className="mt-1 flex gap-1.5" aria-hidden>
          {Array.from({ length: last + 1 }, (_, n) => (
            <span key={n} className={`size-1.5 rounded-full ${n <= i ? "bg-accent" : "bg-border-strong"}`} />
          ))}
        </div>
        <div className="flex items-center gap-2">
          {i === 0 ? (
            <button type="button" onClick={close} className="btn btn-ghost">
              Skip tour
            </button>
          ) : (
            <button type="button" onClick={() => to(i - 1)} className="btn btn-ghost">
              <ArrowLeft size={16} strokeWidth={1.75} /> Back
            </button>
          )}
          <div className="flex-1" />
          <button
            type="button"
            data-primary
            onClick={() => (i < last ? to(i + 1) : close())}
            className="btn btn-primary"
          >
            {i === 0 ? (
              <>
                Show me around <ArrowRight size={16} strokeWidth={1.75} />
              </>
            ) : i < last ? (
              <>
                Next <ArrowRight size={16} strokeWidth={1.75} />
              </>
            ) : (
              <>
                <Check size={16} strokeWidth={1.75} /> Start planning
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
