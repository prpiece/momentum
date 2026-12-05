/** The app mark (D385): the M app icon, a rounded tile in `--mark` (icon blue in light, near-black in dark). `size` is its side in px. */
export function Logo({ size = 28, className }: { size?: number; className?: string }) {
  return (
    <svg viewBox="40 40 944 944" width={size} height={size} aria-hidden="true" className={`shrink-0 ${className ?? ""}`}>
      <rect x="40" y="40" width="944" height="944" rx="220" fill="var(--mark)" />
      <path d={M_PATH} fill="#FFFFFF" />
    </svg>
  );
}

/** The M: two rising waves (the same path as assets/app-icon.svg). */
const M_PATH =
  "M168 676 Q152 676 164 660 L354 422 C398 366 488 364 526 418 C546 446 544 488 522 516 L462 590 C454 552 426 544 402 572 L326 662 Q314 676 294 676 Z M446 676 Q426 676 438 656 L636 402 C684 340 784 346 824 410 C836 430 842 454 842 484 L842 666 Q842 676 832 676 L720 676 Q710 676 710 666 L710 562 C710 532 680 524 658 552 L578 660 Q564 676 542 676 Z";
