import { useSettings } from "../../stores/settings";

/** The profile picture from Settings → Account, or the name's initials on ink. */
export function Avatar({ name, size = 28 }: { name: string; size?: number }) {
  const src = useSettings((s) => s.settings.avatar);
  const words = name.replace(/^@/, "").split(/[\s._-]+/).filter(Boolean);
  const initials = (words.length > 1 ? words[0][0] + words[1][0] : (words[0] ?? "M").slice(0, 2)).toUpperCase();
  const box = { width: size, height: size };
  if (src) return <img src={src} alt="" aria-hidden style={box} className="shrink-0 rounded-full object-cover" />;
  return (
    <span aria-hidden style={{ ...box, fontSize: size * 0.41 }} className="grid shrink-0 place-items-center rounded-full bg-fg font-semibold text-surface">
      {initials}
    </span>
  );
}
