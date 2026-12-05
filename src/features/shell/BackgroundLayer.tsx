import { useEffect, useState } from "react";
import { imageUrl } from "../../lib/appFiles";
import { useSettings } from "../../stores/settings";
import { toast } from "../../stores/ui";

/**
 * The user's background (D222), behind the task list only: the sidebar and other pages stay solid.
 * An image gets a `--bg` veil of `dim` percent so text keeps its contrast, and a small blur unless `blur` is off.
 */
export function BackgroundLayer() {
  const bg = useSettings((s) => s.settings.background);
  const contrast = useSettings((s) => s.settings.contrast);
  const file = bg.kind === "image" ? bg.file : null;
  const [url, setUrl] = useState<{ file: string; src: string } | null>(null);
  useEffect(() => {
    if (!file) return;
    let live = true;
    void imageUrl("backgrounds", file).then((src) => live && src && setUrl({ file, src }));
    return () => {
      live = false;
    };
  }, [file]);
  const src = url?.file === file ? url?.src : null;
  if (bg.kind === "none" || contrast === "high" || document.documentElement.dataset.contrast === "high") return null;
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute inset-0 overflow-hidden"
      style={{ background: bg.kind === "color" ? `color-mix(in srgb, ${bg.hex} 20%, var(--bg))` : "var(--bg)" }}
    >
      {bg.kind === "image" && src && (
        <>
          <img
            src={src}
            alt=""
            // A blur the user chooses for their own wallpaper (Settings → Appearance); static, never on chrome. A documented exception to the no-blur rule (DES-10).
            className={`size-full object-cover ${bg.blur ? "scale-105 blur-[6px]" : ""}`}
            draggable={false}
            onError={() => toast("The background image couldn't be loaded. Choose it again in Settings → Appearance.")}
          />
          <div className="absolute inset-0 bg-bg" style={{ opacity: bg.dim / 100 }} />
        </>
      )}
    </div>
  );
}
