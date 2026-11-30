/** The app mark (D382): the launch site's four-line ASCII rocket, in the accent. `size` is its height in px. */
export function Logo({ size = 28, className }: { size?: number; className?: string }) {
  return (
    <pre aria-hidden="true" className={`m-0 select-none text-accent-text ${className ?? ""}`} style={{ font: `700 ${size / 4}px/1 var(--font-timer)` }}>
      {" /\\\n|()|\n|  |\n/||\\"}
    </pre>
  );
}
