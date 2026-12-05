import { IconPicker, ListGlyph } from "../../components/ui/AppIcon";
import { Archive, Pin, Share2, Trash2, Users } from "lucide-react";
import { type ReactNode, useMemo, useState } from "react";
import { ColorField } from "../../components/ui/ColorField";
import { Button, Dialog } from "../../components/ui/Dialog";
import { Switch } from "../../components/ui/Switch";
import { ACCENT_PRESETS } from "../../domain/color";
import type { TaskList } from "../../domain/types";
import { useSync } from "../../lib/sync/engine";
import { withStructureUndo } from "../../stores/undo";
import { addList, removeList, updateList, useData } from "../../stores/data";
import { useListPeople } from "../../stores/members";
import { useSettings } from "../../stores/settings";
import { confirm, go } from "../../stores/ui";
import { openShare } from "../friends/friendsUi";
import { confirmShareMove } from "../friends/moveGuard";
import { ChatToggle } from "../together/ChatPanel";

function ListSharingSection({ list, onClose }: { list: TaskList; onClose: () => void }) {
  const me = useSync((s) => s.account);
  const { shared, people } = useListPeople(list.id);
  const notify = useSettings((s) => s.settings.notify);
  const mutedLists: string[] = (notify as { mutedLists?: string[] }).mutedLists ?? [];
  const muted = mutedLists.includes(list.id);

  const summary = useMemo(() => {
    if (!shared) return "Private";
    const seen = new Set<string>();
    const others = people.filter((p) => {
      if (p.id === me || seen.has(p.id)) return false;
      seen.add(p.id);
      return true;
    });
    if (others.length === 0) return "Shared (only you so far)";
    const names = others.map((p) => p.displayName || `@${p.handle}`);
    if (names.length <= 3) return `Shared with ${names.join(", ")}`;
    return `Shared with ${names.slice(0, 2).join(", ")} and ${names.length - 2} more`;
  }, [shared, people, me]);

  const toggleMute = (v: boolean) => {
    const next = v ? [...new Set([...mutedLists, list.id])] : mutedLists.filter((id) => id !== list.id);
    useSettings.getState().update({ notify: { ...notify, mutedLists: next } as typeof notify });
  };

  return (
    <section className="space-y-3 border-t border-border pt-4">
      <div className="t-label text-muted">Sharing & collaboration</div>
      <div className="flex items-center justify-between gap-3 rounded-control border border-border bg-surface-2 px-3 py-2.5">
        <div className="flex min-w-0 items-center gap-2 text-sm text-fg">
          <Users size={15} strokeWidth={1.75} className="shrink-0 text-fg-2" />
          <span className="truncate">{summary}</span>
        </div>
        <Button
          variant="secondary"
          className="btn-sm shrink-0"
          onClick={() => {
            onClose();
            openShare("list", list.id);
          }}
        >
          <Share2 size={14} /> {shared ? "Manage sharing…" : "Share…"}
        </Button>
      </div>
      {shared && (
        <div className="space-y-3 pt-1">
          <ChatToggle listId={list.id} />
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="text-sm font-medium text-fg">Mute chat notifications</div>
              <p className="text-[length:var(--fs-sm)] text-fg-2">Silence incoming chat alerts for this list.</p>
            </div>
            <Switch checked={muted} label="Mute chat notifications" onChange={toggleMute} />
          </div>
        </div>
      )}
    </section>
  );
}

/** Create (no `list`) or edit a list. */
export function ListDialog({ list, onClose, folderId = null }: { list?: TaskList; onClose: () => void; folderId?: string | null }) {
  const folderMap = useData((s) => s.folders);
  const folders = useMemo(() => Object.values(folderMap).sort((a, b) => a.sortOrder - b.sortOrder), [folderMap]);
  const [name, setName] = useState(list?.name ?? "");
  const [icon, setIcon] = useState<string | null>(list?.icon ?? null);
  const [color, setColor] = useState<string | null>(list?.color ?? ACCENT_PRESETS[0].hex);
  const [folder, setFolder] = useState<string | null>(list?.folderId ?? folderId);
  const [tint, setTint] = useState(list?.tint ?? false);

  const save = async () => {
    if (!name.trim()) return;
    if (list && folder && folder !== list.folderId && !(await confirmShareMove("folder", folder, `“${list.name}”`))) return;
    const patch = { name: name.trim(), icon, color, folderId: folder, tint };
    if (list) updateList(list.id, patch);
    else {
      const l = addList(patch.name, folder);
      updateList(l.id, patch);
      go(`list:${l.id}`);
    }
    onClose();
  };

  return (
    <Dialog label={list ? "List settings" : "New list"} onClose={onClose}>
      <form
        className="space-y-5 p-6"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <h2 className="t-heading">{list ? "List settings" : "New list"}</h2>
        <label className="block">
          <span className="mb-1.5 block t-label text-muted">Name</span>
          <div className="input-wrap h-[var(--control-lg)]">
            <ListGlyph icon={icon} color={color} size={18} />
            <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. School" />
          </div>
        </label>

        <fieldset>
          <legend className="mb-1.5 t-label text-muted">Color</legend>
          <ColorField value={color ?? ACCENT_PRESETS[0].hex} onChange={setColor} />
        </fieldset>

        <fieldset>
          <legend className="mb-1.5 t-label text-muted">Icon</legend>
          <IconPicker value={icon} onChange={setIcon} color={color ?? undefined} none="Dot" />
        </fieldset>

        <div className="flex flex-wrap items-center gap-4">
          <label className="flex items-center gap-2 text-sm">
            Folder
            <select value={folder ?? ""} onChange={(e) => setFolder(e.target.value || null)} className="input h-9">
              <option value="">None</option>
              {folders.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={tint} onChange={(e) => setTint(e.target.checked)} className="size-4 accent-[var(--accent)]" />
            Tint background
          </label>
        </div>

        {list && <ListSharingSection list={list} onClose={onClose} />}
        <div className="flex items-center gap-2 border-t border-border pt-4">
          {list && (
            <>
              <Button title={list.pinned ? "Unpin" : "Pin to top"} onClick={() => (updateList(list.id, { pinned: !list.pinned }), onClose())}>
                <Pin size={15} /> {list.pinned ? "Unpin" : "Pin"}
              </Button>
              <Button onClick={() => (updateList(list.id, { archived: !list.archived }), onClose())}>
                <Archive size={15} /> {list.archived ? "Unarchive" : "Archive"}
              </Button>
              <Button
                variant="ghost"
                aria-label="Delete list"
                title="Delete list"
                className="text-danger"
                onClick={async () => {
                  if (await confirm(`Delete “${list.name}”?`, "The list and all its tasks are deleted. You can undo it right after.")) {
                    withStructureUndo(`Deleted “${list.name}”`, () => removeList(list.id));
                    go("inbox");
                    onClose();
                  }
                }}
              >
                <Trash2 size={15} />
              </Button>
            </>
          )}
          <div className="flex-1" />
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" type="submit" disabled={!name.trim()}>
            {list ? "Save" : "Create list"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

export function ListDialogButton({ list, children, folderId, className = "size-8" }: { list?: TaskList; children: ReactNode; folderId?: string | null; className?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" aria-label={list ? "List settings" : "New list"} title={list ? "List settings" : "New list"} onClick={() => setOpen(true)} className={`btn btn-ghost icon-btn text-muted ${className}`}>
        {children}
      </button>
      {open && <ListDialog list={list} folderId={folderId} onClose={() => setOpen(false)} />}
    </>
  );
}
