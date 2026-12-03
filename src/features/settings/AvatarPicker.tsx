import { useRef } from "react";
import { Avatar } from "../../components/ui/Avatar";
import { useSettings } from "../../stores/settings";
import { toast } from "../../stores/ui";

const SIZE = 128;

/** Shrinks the picked image to a 128px square JPEG (centre crop), small enough to keep in settings and sync. */
async function toAvatar(file: File): Promise<string> {
  const img = await createImageBitmap(file);
  const side = Math.min(img.width, img.height);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = SIZE;
  canvas.getContext("2d")!.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, SIZE, SIZE);
  img.close();
  return canvas.toDataURL("image/jpeg", 0.85);
}

/** Settings → Account: the profile picture shown in the sidebar. */
export function AvatarPicker({ name }: { name: string }) {
  const has = useSettings((s) => !!s.settings.avatar);
  const input = useRef<HTMLInputElement>(null);
  const set = (avatar: string | null) => useSettings.getState().update({ avatar });
  return (
    <div className="flex items-center gap-3">
      <Avatar name={name} size={48} />
      <button type="button" className="btn btn-secondary" onClick={() => input.current?.click()}>
        {has ? "Change picture" : "Add picture"}
      </button>
      {has && (
        <button type="button" className="btn btn-ghost text-muted" onClick={() => set(null)}>
          Remove
        </button>
      )}
      <input
        ref={input}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) toAvatar(f).then(set, () => toast("Couldn't read that image. Try a PNG or JPEG."));
        }}
      />
    </div>
  );
}
