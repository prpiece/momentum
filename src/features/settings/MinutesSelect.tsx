import { formatMinutes } from "../../domain/dates";

/** A choice of minute counts; a saved value that isn't a preset still shows. `none` adds a null choice with that label. */
export function MinutesSelect({ label, value, presets, none, onChange }: { label: string; value: number | null; presets: readonly number[]; none?: string; onChange: (v: number | null) => void }) {
  const opts = [...new Set(value === null ? presets : [...presets, value])].sort((a, b) => a - b);
  return (
    <select aria-label={label} value={value === null ? "" : String(value)} onChange={(e) => onChange(e.target.value === "" ? null : Number(e.target.value))} className="input w-auto tabular-nums">
      {none && <option value="">{none}</option>}
      {opts.map((m) => (
        <option key={m} value={m}>
          {formatMinutes(m)}
        </option>
      ))}
    </select>
  );
}
