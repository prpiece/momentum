/** The app mark (D385): the M app icon, a rounded tile in `--mark` (icon blue in light, near-black in dark). `size` is its side in px. */
export function Logo({ size = 28, className }: { size?: number; className?: string }) {
  return (
    <svg viewBox="0 0 1024 1024" width={size} height={size} aria-hidden="true" className={`shrink-0 ${className ?? ""}`}>
      <rect x="8" y="8" width="1008" height="1008" rx="232" fill="var(--mark)" stroke="var(--border-strong)" strokeWidth="16" />
      <path d={M_PATH} fill="#FFFFFF" />
    </svg>
  );
}

/** The M: two rising waves (the same path as assets/app-icon.svg). */
const M_PATH =
  "M232 720 L372 372 Q392 322 442 322 Q492 322 512 372 L560 492 L612 372 Q632 322 682 322 Q732 322 752 372 L852 620 Q872 672 832 700 Q800 720 760 700 L682 520 L602 720 Q590 744 562 744 L522 744 Q494 744 482 720 L442 520 L362 720 Q350 744 322 744 L272 744 Q222 744 232 720 Z";
