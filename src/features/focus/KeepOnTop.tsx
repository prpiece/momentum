import { useEffect, useState } from "react";
import { Switch } from "../../components/ui/Switch";
import { isTauri } from "../../db/client";

const mini = async () => (await import("@tauri-apps/api/window")).Window.getByLabel("mini");

/** "Keep the timer on top": shows or hides the small always-on-top mini window (desktop only). */
export function KeepOnTop() {
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (!isTauri) return;
    const read = () => void mini().then((w) => w?.isVisible()).then((v) => setOn(v === true));
    read();
    window.addEventListener("focus", read);
    return () => window.removeEventListener("focus", read);
  }, []);
  if (!isTauri) return null;
  const set = async (v: boolean) => {
    const w = await mini();
    await (v ? w?.show() : w?.hide());
    setOn(v);
  };
  return (
    <label className="flex items-center justify-between gap-3 border-t border-border px-3 py-3 first:border-t-0">
      <span className="flex flex-col gap-0.5">
        <span className="font-medium">Keep the timer on top</span>
        <span className="text-[length:var(--fs-xs)] text-muted">A small window over other apps</span>
      </span>
      <Switch checked={on} onChange={(v) => void set(v)} label="Keep the timer on top" />
    </label>
  );
}
