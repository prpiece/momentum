import { useEffect, useRef } from "react";
import { render } from "../lib/asciiRocket";
import { reducedMotion } from "../lib/motion";

const FONT = "700 var(--rocket-size)/1 var(--font-timer)";

/** The 3D ASCII rocket (D382). It spins at 24 fps and draws one still frame under reduced motion.
 *  Size comes from `rows` (detail) and `px` (character size): never scale it with CSS. */
export function Rocket({ rows = 36, px = 4, className }: { rows?: number; px?: number; className?: string }) {
  const body = useRef<HTMLPreElement>(null);
  const flame = useRef<HTMLPreElement>(null);
  useEffect(() => {
    const paint = (time: number) => {
      const out = render({ rows, time });
      if (body.current) body.current.textContent = out.body;
      if (flame.current) flame.current.textContent = out.flame;
    };
    paint(0);
    if (reducedMotion()) return;
    const start = performance.now();
    let raf = 0;
    let last = 0;
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      if (now - last < 1000 / 24) return;
      last = now;
      paint((now - start) / 1000);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [rows]);
  const style = { font: FONT, ["--rocket-size" as string]: `${px}px`, fontVariantLigatures: "none" };
  return (
    <div aria-hidden="true" className={`relative inline-block select-none ${className ?? ""}`}>
      <pre ref={body} className="m-0 whitespace-pre text-[var(--rocket)]" style={style} />
      <pre ref={flame} className="absolute left-0 top-0 m-0 whitespace-pre text-[var(--flame)]" style={style} />
    </div>
  );
}
