import { type CSSProperties } from "react";
import { ACCENTS, type AccentId } from "../../domain/color";

export function AccentPicker({ value, onChange }: { value: AccentId; onChange: (id: AccentId) => void }) {
  const swatch = "size-[22px] rounded-full swatch";
  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Accent color">
      {ACCENTS.map((p) => (
        <button
          key={p.id}
          type="button"
          title={p.name}
          aria-label={p.name}
          aria-pressed={p.id === value}
          onClick={() => onChange(p.id)}
          className={swatch}
          style={{ "--sw": p.light, "--sw-d": p.dark } as CSSProperties}
        >
        </button>
      ))}
    </div>
  );
}
