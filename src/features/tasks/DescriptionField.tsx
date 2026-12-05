import { ImagePlus, Paperclip } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { pickFile } from "../../db/backup";
import { isTauri } from "../../db/client";
import { importImage, MAX_IMAGE_BYTES, newFileAttachmentName, newImageName, writeImage } from "../../lib/appFiles";
import { type Task } from "../../domain/types";
import { updateTask, useData } from "../../stores/data";
import { toast } from "../../stores/ui";
import { NoteMarkdown } from "./NoteMarkdown";

export function Description({ task, readOnly }: { task: Task; readOnly?: boolean }) {
  const [editing, setEditing] = useState(false);
  const [v, setV] = useState(task.description);
  useEffect(() => setV(task.description), [task.description]);
  const ref = useRef<HTMLTextAreaElement>(null);
  const insert = (name: string, md = `![](attachment:${name})`) => {
    // The native file dialog blurs the textarea, which saves and (for a non-empty note) unmounts it before we get here.
    // So save the reference ourselves: at the caret when the editor is still open, else appended to the saved note.
    const el = ref.current;
    if (!el) {
      const cur = useData.getState().tasks[task.id]?.description ?? "";
      return updateTask(task.id, { description: cur ? `${cur}

${md}` : md });
    }
    const at = el.selectionStart;
    const next = el.value.slice(0, at) + md + el.value.slice(el.selectionEnd);
    setV(next);
    updateTask(task.id, { description: next });
    requestAnimationFrame(() => el.setSelectionRange(at + md.length, at + md.length));
  };
  const fail = (err: unknown) => toast(err instanceof Error ? err.message : String(err));
  const addImages = async (files: File[]) => {
    if (!isTauri) return toast("Images work in the desktop app.");
    for (const f of files) {
      const name = newImageName(f.type || f.name);
      if (!name) toast(`${f.name || "That file"} isn't a PNG, JPG, GIF or WebP image.`);
      else if (f.size > MAX_IMAGE_BYTES) toast("Images can be at most 10 MB.");
      else
        try {
          await writeImage("attachments", name, f);
          insert(name);
        } catch (err) {
          fail(err);
        }
    }
  };
  const pickImage = async () => {
    if (!isTauri) return toast("Images work in the desktop app.");
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      const path = await invoke<string | null>("pick_path", { save: false, name: "Images", extensions: ["png", "jpg", "jpeg", "gif", "webp"] });
      if (!path) return;
      const name = newImageName(path);
      if (!name) return toast("That isn't a PNG, JPG, GIF or WebP image.");
      await importImage("attachments", name, path);
      insert(name);
    } catch (err) {
      fail(err);
    }
  };
  const attachFile = async () => {
    if (!isTauri) return toast("Files work in the desktop app.");
    try {
      const path = await pickFile(["pdf", "txt"], "PDF or text file");
      if (!path) return;
      const name = newFileAttachmentName(path);
      if (!name) return toast("Only PDF and text files can be attached here.");
      await importImage("attachments", name, path);
      const label = (path.split(/[\\/]/).pop() ?? "file").replace(/[[\]]/g, "");
      insert(name, `[${label}](attachment:${name})`);
    } catch (err) {
      fail(err);
    }
  };
  if (readOnly)
    return task.description ? (
      <div className="prose-md min-h-24 rounded-control py-1 pl-[30px] pr-1 text-fg-2">
        <NoteMarkdown>{task.description}</NoteMarkdown>
      </div>
    ) : (
      <p className="py-2 pl-[30px] text-[length:var(--fs-sm)] text-muted">No notes.</p>
    );
  if (!editing && task.description)
    return (
      <div
        role="button"
        tabIndex={0}
        aria-label="Edit description"
        // A drag that selected text stays in read mode, so the selection stays visible and copyable (D361).
        onClick={(e) => !(e.target instanceof Element && e.target.closest("a")) && !!window.getSelection()?.isCollapsed && setEditing(true)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            setEditing(true);
          }
        }}
        className="prose-md min-h-24 cursor-text rounded-control py-1 pl-[30px] pr-1 text-fg-2 hover:bg-surface-2"
      >
        <NoteMarkdown>{task.description}</NoteMarkdown>
      </div>
    );
  return (
    <div className="flex min-h-24 flex-col">
      <textarea
        ref={ref}
        autoFocus={editing}
        value={v}
        onChange={(e) => setV(e.target.value)}
        onFocus={() => setEditing(true)}
        onBlur={() => {
          setEditing(false);
          if (v !== task.description) updateTask(task.id, { description: v });
        }}
        onPaste={(e) => {
          const imgs = [...e.clipboardData.files].filter((f) => f.type.startsWith("image/"));
          if (!imgs.length) return;
          e.preventDefault();
          void addImages(imgs);
        }}
        onDragOver={(e) => e.dataTransfer.types.includes("Files") && e.preventDefault()}
        onDrop={(e) => {
          if (!e.dataTransfer.files.length) return;
          e.preventDefault();
          void addImages([...e.dataTransfer.files]);
        }}
        placeholder="Write a note… (Markdown supported; paste or drop images)"
        aria-label="Description"
        className="field-sizing-content min-h-24 w-full resize-none rounded-control bg-transparent py-1 pl-[30px] pr-1 text-fg-2 outline-none placeholder:text-muted focus-visible:ring-2 focus-visible:ring-accent-text"
      />
      {editing && (
        // mouseDown is prevented so the textarea keeps focus (a blur would save and leave edit mode).
        <div className="ml-[22px] mt-1 flex gap-1">
          <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => void pickImage()} className="btn btn-ghost btn-sm">
            <ImagePlus size={16} strokeWidth={1.75} /> Add image
          </button>
          <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => void attachFile()} className="btn btn-ghost btn-sm">
            <Paperclip size={16} strokeWidth={1.75} /> Attach file
          </button>
        </div>
      )}
    </div>
  );
}
