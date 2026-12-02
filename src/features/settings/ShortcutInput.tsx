import { useState } from "react";
import { keyLabel } from "../../lib/platform";
import { shortcutProblem } from "../../lib/os";
import { toast } from "../../stores/ui";

/** Click, then press a combination (Ctrl/Alt plus a key) to record it. */
export function ShortcutInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [recording, setRecording] = useState(false);
  const label = keyLabel(value.replace("CommandOrControl", "Ctrl").split("+").join(" + "));
  return (
    <button
      type="button"
      onClick={() => setRecording(true)}
      onBlur={() => setRecording(false)}
      onKeyDown={(e) => {
        if (!recording) return;
        e.preventDefault();
        if (e.key === "Escape") return setRecording(false);
        if (["Control", "Shift", "Alt", "Meta"].includes(e.key)) return;
        if (!e.ctrlKey && !e.altKey && !e.metaKey) return;
        const key = e.code.startsWith("Key") ? e.code.slice(3) : e.code.startsWith("Digit") ? e.code.slice(5) : e.code;
        const accel = [e.ctrlKey || e.metaKey ? "CommandOrControl" : "", e.altKey ? "Alt" : "", e.shiftKey ? "Shift" : "", key].filter(Boolean).join("+");
        const problem = shortcutProblem(accel);
        if (problem) toast(problem);
        else onChange(accel);
        setRecording(false);
      }}
      className={`btn min-w-40 tabular-nums ${recording ? "border-accent-text bg-accent-soft text-fg" : "btn-secondary"}`}
    >
      {recording ? "Press keys…" : label}
    </button>
  );
}
