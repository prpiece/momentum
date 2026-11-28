import { closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { format } from "date-fns";
import { Ban, CalendarCheck, CalendarDays, Check, ChevronRight, Copy, FastForward, Flag, GripVertical, Hash, Hourglass, ImagePlus, Paperclip, Pin, Plus, Send, Timer, Trash2, User, X } from "lucide-react";
import { skipMissedWithUndo } from "./taskMenu";
import { ListGlyph } from "../../components/ui/AppIcon";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { Dialog, IconButton } from "../../components/ui/Dialog";
import { MenuItem, Popover, useMenu } from "../../components/ui/Popover";
import { TaskCheckbox } from "../../components/ui/TaskCheckbox";
import { pickFile } from "../../db/backup";
import { isTauri } from "../../db/client";
import { loadActivity } from "../../db/repo";
import { DropLine, dropSide, SORT_TRANSITION } from "../../lib/dnd";
import { importImage, MAX_IMAGE_BYTES, newFileAttachmentName, newImageName, writeImage } from "../../lib/appFiles";
import { missedKeys, scheduleForKey, summarizeSchedule } from "../../domain/recurrence";
import { MAX_SUBTASK_DEPTH, PRIORITIES, PRIORITY_LABEL, PRIORITY_VAR, type Activity, type Task } from "../../domain/types";
import { depthOf, duplicateTask, ensureTags, reorderTask, uid, updateTask, useData } from "../../stores/data";
import { useFocus } from "../../stores/focus";
import { actualMinutes, actualVsEstimate } from "../../domain/timeReport";
import { useSettings } from "../../stores/settings";
import { closeDrawer, openTask, toast, useUi } from "../../stores/ui";
import { openSend } from "../friends/friendsUi";
import { confirmShareMove } from "../friends/moveGuard";
import { deleteTasks, editTask, setWontDo, toggleDone } from "./actions";
import { NoteMarkdown } from "./NoteMarkdown";
import { addField, InlineAdd } from "./InlineAdd";
import { DeadlineEditor, DurationEditor, WaitingEditor } from "./PlanningEditors";
import { ScheduleEditor } from "./ScheduleEditor";
import { TaskComments } from "./TaskComments";
import { durationMinutes, formatMinutes, relativeDayLabel, todayLocal } from "../../domain/dates";
import { deadlinePassed } from "../../domain/taskViews";
import { blockedBy } from "../../domain/waiting";
import { parseQuickAdd, tokenPatch, type ParsedTask } from "../../domain/quickAdd";
import { listByName, listNames } from "../../stores/quickAddSubmit";
import { useDerived } from "./selectors";
import { assignable } from "../../domain/assignee";
import { entrySource, planUndo } from "../../domain/changeHistory";
import { taskToRow } from "../../db/rows";
import { useSync } from "../../lib/sync/engine";
import { undoChange } from "../../stores/changeUndo";
import { canEdit } from "../../stores/data";
import { useAssigneeLabel, useListPeople, useMembers } from "../../stores/members";
import { DrawerPlan } from "./DrawerPlan";
import { StudyControl } from "./StudyControl";

/** Closing blurs first, so a draft in the title, notes or a checklist item commits on its onBlur instead of being lost (UI-06). */
const closeSaving = () => {
  (document.activeElement as HTMLElement | null)?.blur?.();
  closeDrawer();
};

/** Slide-over detail panel, docked on the side opposite the sidebar. */
export function TaskDrawer() {
  const drawer = useUi((s) => s.drawer);
  const task = useData((s) => (drawer ? s.tasks[drawer.id] : undefined));
  const side = useSettings((s) => (s.settings.sidebarSide === "left" ? "right" : "left"));
  const centered = useSettings((s) => s.settings.taskOpen === "center");

  useEffect(() => {
    if (drawer && (!task || task.deletedAt)) closeDrawer();
  }, [drawer, task]);

  if (!drawer || !task || task.deletedAt) return null;
  // Centred (D215): the same editor body in a modal over the app. The global j/k/etc. keys pause while it is open.
  if (centered)
    return (
      <Dialog label="Task details" width="max-w-[min(640px,100%)]" onClose={closeSaving}>
        <div className="flex max-h-[calc(100dvh-2rem)] min-h-[min(420px,calc(100dvh-2rem))] flex-col">
          <DrawerBody key={task.id} task={task} occurrenceKey={drawer.key} />
        </div>
      </Dialog>
    );
  return (
    <aside
      data-task-drawer
      key={task.id}
      aria-label="Task details"
      className={`layer layer-raised ${side === "right" ? "vt-drawer-right right-0 border-y-0 border-r-0" : "vt-drawer-left left-0 border-y-0 border-l-0"} absolute bottom-0 top-12 z-40 flex w-[clamp(340px,36vw,440px)] max-w-full flex-col max-[719px]:w-full`}
      onKeyDown={(e) => {
        if (e.key === "Escape" && !(e.target instanceof HTMLTextAreaElement)) closeSaving();
      }}
    >
      <DrawerBody task={task} occurrenceKey={drawer.key} />
    </aside>
  );
}

function DrawerBody({ task: t, occurrenceKey }: { task: Task; occurrenceKey: string | null }) {
  const derived = useDerived();
  const lists = useData((s) => s.lists);
  const tags = useData((s) => s.tags);
  const parent = useData((s) => (t.parentId ? s.tasks[t.parentId] : undefined));
  const vm = derived.byId.get(t.id);
  const key = occurrenceKey ?? vm?.key ?? null;
  const shown = t.recurrence && key ? scheduleForKey(t.schedule, key) : (vm?.schedule ?? t.schedule);
  const set = (patch: Partial<Task>) => updateTask(t.id, patch);
  const tasksById = useData((s) => s.tasks);

  const list = lists[t.listId];
  const missed = t.status === "open" ? missedKeys(t, todayLocal()).length : 0;
  const icon = (I: typeof Pin) => <I size={16} strokeWidth={1.75} />;
  return (
    <>
      <header className="flex h-12 shrink-0 items-center gap-0.5 border-b border-border pl-5 pr-2">
        <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1 text-[length:var(--fs-sm)] text-muted">
          <span className="truncate">{list?.name}</span>
          {parent && (
            <>
              <ChevronRight size={14} className="shrink-0" aria-hidden />
              <button type="button" onClick={() => openTask(parent.id)} className="min-w-0 truncate rounded-xs hover:text-fg">
                {parent.title}
              </button>
            </>
          )}
        </nav>
        <div className="flex-1" />
        <IconButton className="btn-sm" label={t.pinned ? "Unpin" : "Pin"} active={t.pinned} onClick={() => set({ pinned: !t.pinned })}>
          {icon(Pin)}
        </IconButton>
        <IconButton className="btn-sm" label="Duplicate" onClick={() => duplicateTask(t.id)}>
          {icon(Copy)}
        </IconButton>
        {missed > 0 && (
          <IconButton className="btn-sm" label={`Skip ${missed} missed to today`} onClick={() => skipMissedWithUndo(t.id)}>
            {icon(FastForward)}
          </IconButton>
        )}
        <IconButton className="btn-sm" label="Send to friend" onClick={() => openSend(t.id)}>
          {icon(Send)}
        </IconButton>
        <IconButton className="btn-sm" label={t.status === "wont_do" ? "Reopen" : "Won't do"} active={t.status === "wont_do"} onClick={() => setWontDo(t.id, key)}>
          {icon(Ban)}
        </IconButton>
        <IconButton className="btn-sm" label="Delete" onClick={() => void deleteTasks([t.id], key)}>
          {icon(Trash2)}
        </IconButton>
        <IconButton className="btn-sm" label="Close" onClick={closeDrawer}>
          {icon(X)}
        </IconButton>
      </header>

      <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-6 py-5 max-[719px]:px-[var(--gutter)] anim-stagger [&>*]:shrink-0">
        <div className="flex items-start gap-3">
          <div className="pt-1.5">
            <TaskCheckbox status={t.status} priority={t.priority} onToggle={() => toggleDone(t.id, key)} label="Complete" />
          </div>
          <TitleInput task={t} occurrenceKey={key} />
        </div>

        {/* Properties (D198): chips under the title, each opening its editor; they wrap instead of clipping. */}
        <div className="flex flex-wrap gap-1.5 pl-[30px]">
          {!parent && (
            <Prop label="List" text={list?.name ?? "None"} value={list ? <><ListGlyph icon={list.icon} color={list.color} size={14} />{list.name}</> : null}>
              {(close) => (
                <div role="menu" className="max-h-64 min-w-44 overflow-y-auto">
                  {Object.values(lists)
                    .filter((l) => !l.archived || l.id === t.listId)
                    .sort((a, b) => a.sortOrder - b.sortOrder)
                    .map((l) => (
                      <MenuItem key={l.id} active={l.id === t.listId} onSelect={() => (close(), l.id === t.listId ? undefined : void confirmShareMove("list", l.id, "this task", t.listId).then((ok) => ok && set({ listId: l.id })))}>
                        {l.name}
                      </MenuItem>
                    ))}
                </div>
              )}
            </Prop>
          )}
          <Prop label="Planned" text={summarizeSchedule(shown, t.recurrence?.rule ?? null)} value={shown.kind !== "none" ? <>{icon(CalendarDays)}{summarizeSchedule(shown, t.recurrence?.rule ?? null)}</> : null}>
            {() => (
              <div className="w-80 max-w-full p-3">
                <ScheduleEditor
                  schedule={shown}
                  recurrence={t.recurrence}
                  reminders={t.reminders}
                  onSchedule={(schedule) => void editTask(t.id, { schedule }, key)}
                  onRecurrence={(recurrence) => void editTask(t.id, { recurrence, ...(recurrence && t.schedule.kind === "none" ? { schedule: shown } : {}) }, key)}
                  onReminders={(reminders) => set({ reminders })}
                />
              </div>
            )}
          </Prop>
          <Prop
            label="Deadline"
            text={t.deadline ? `by ${relativeDayLabel(t.deadline, todayLocal())}` : "None"}
            value={t.deadline ? <span className={`inline-flex items-center gap-1.5 ${deadlinePassed(t, todayLocal()) ? "text-danger" : ""}`}>{icon(CalendarCheck)}by {relativeDayLabel(t.deadline, todayLocal())}</span> : null}
          >
            {(close) => (
              <div className="p-3">
                <DeadlineEditor value={t.deadline} onChange={(deadline) => (set({ deadline }), close())} />
              </div>
            )}
          </Prop>
          <Prop
            label="Duration"
            text={(durationMinutes(shown) ?? t.durationMin) ? formatMinutes(durationMinutes(shown) ?? t.durationMin ?? 0) : "None"}
            value={(durationMinutes(shown) ?? t.durationMin) ? <>{icon(Timer)}<span className="tabular-nums">{formatMinutes(durationMinutes(shown) ?? t.durationMin ?? 0)}</span></> : null}
          >
            {() => (
              <div className="p-3">
                <DurationEditor value={t.durationMin} timedMinutes={durationMinutes(shown)} onChange={(durationMin) => set({ durationMin })} />
              </div>
            )}
          </Prop>
          <ActualTime taskId={t.id} estimate={durationMinutes(shown) ?? t.durationMin} />
          <Prop
            label="Waiting for"
            text={t.waiting ? waitingText(t, tasksById) : "None"}
            value={t.waiting ? <>{icon(Hourglass)}{waitingText(t, tasksById)}</> : null}
          >
            {(close) => (
              <div className="p-3">
                <WaitingEditor task={t} onChange={(waiting) => (set({ waiting }), close())} />
              </div>
            )}
          </Prop>
          <Prop
            label="Priority"
            text={PRIORITY_LABEL[t.priority]}
            value={t.priority ? <><Flag size={16} strokeWidth={1.75} style={{ color: PRIORITY_VAR[t.priority] }} fill={PRIORITY_VAR[t.priority]} />{PRIORITY_LABEL[t.priority]}</> : null}
          >
            {(close) => (
              <div role="menu" aria-label="Priority">
                {[...PRIORITIES].reverse().map((p) => (
                  <MenuItem key={p} active={t.priority === p} icon={<Flag size={16} strokeWidth={1.75} style={{ color: PRIORITY_VAR[p] }} fill={p ? PRIORITY_VAR[p] : "none"} />} onSelect={() => (set({ priority: p }), close())}>
                    {PRIORITY_LABEL[p]}
                  </MenuItem>
                ))}
              </div>
            )}
          </Prop>
          <AssignProp task={t} />
          <Prop
            label="Tags"
            quiet
            text={t.tags.length ? t.tags.map((id) => tags[id]?.name).filter(Boolean).map((n) => `#${n}`).join(" ") : "None"}
            value={t.tags.length ? t.tags.map((id) => tags[id] && `#${tags[id].name}`).filter(Boolean).join(" ") : null}
          >
            {() => (
              <div className="w-72 max-w-full p-3">
                <TagEditor task={t} tags={tags} />
              </div>
            )}
          </Prop>
        </div>

        <DrawerPlan task={t} shown={shown} occurrenceKey={key} />
        <StudyControl task={t} />
        <Description task={t} />
        <Blocking task={t} />
        <Subtasks task={t} />
        <Checklist task={t} />
        <TaskComments task={t} />
        <ActivityLog task={t} />
      </div>

    </>
  );
}

/**
 * One property chip under the title: its value (or its name, muted, when unset); opens its editor in a popover, and focus returns to the chip on close.
 * Set properties are filled chips; unset ones and tags (`quiet`) have no fill until hovered, the way rows show tags as plain text (D206).
 */
function Prop({ label, text, value, quiet, children }: { label: string; text: string; value: ReactNode; quiet?: boolean; children: (close: () => void) => ReactNode }) {
  const m = useMenu();
  const close = () => (m.close(), m.anchor.current?.focus());
  return (
    <>
      <button
        ref={m.anchor}
        type="button"
        aria-label={`${label}: ${text}`}
        aria-haspopup="dialog"
        aria-expanded={m.open}
        onClick={m.toggle}
        className={`chip h-auto min-h-8 max-w-full gap-1.5 whitespace-normal break-words rounded-control px-2.5 py-1 text-left text-[length:var(--fs-sm)] max-[719px]:min-h-[var(--touch)] [&>svg]:shrink-0 ${value && !quiet ? "hover:bg-border" : "bg-transparent text-muted hover:bg-surface-2 hover:text-fg"}`}
      >
        {value ?? <><Plus size={14} strokeWidth={1.75} />{label}</>}
      </button>
      {m.open && (
        <Popover anchor={m.anchor} onClose={close}>
          {children(close)}
        </Popover>
      )}
    </>
  );
}

/** "Assign to" (D366): only for a task in a shared list; editors and the owner can be picked, viewers only read it. */
function AssignProp({ task: t }: { task: Task }) {
  const { shared, people } = useListPeople(t.listId);
  const me = useSync((s) => s.account);
  const label = useAssigneeLabel(t.assigneeId);
  if (!shared) return null;
  const text = !t.assigneeId ? "Unassigned" : label === "You" ? "You" : label ? `@${label}` : "Someone";
  if (!canEdit(t.listId)) return t.assigneeId ? <span className="chip h-auto min-h-8 gap-1.5 px-2.5 text-[length:var(--fs-sm)]" aria-label={`Assigned to: ${text}`}><User size={16} strokeWidth={1.75} />{text}</span> : null;
  return (
    <Prop label="Assign to" text={text} value={t.assigneeId ? <><User size={16} strokeWidth={1.75} />{text}</> : null}>
      {(close) => (
        <div role="menu" aria-label="Assign to" className="max-h-64 min-w-44 overflow-y-auto">
          <MenuItem active={!t.assigneeId} onSelect={() => (close(), updateTask(t.id, { assigneeId: null }))}>
            Unassigned
          </MenuItem>
          {assignable(people).map((p) => (
            <MenuItem key={p.id} active={p.id === t.assigneeId} onSelect={() => (close(), updateTask(t.id, { assigneeId: p.id }))}>
              {p.id === me ? "You" : `@${p.handle}`}
              {p.displayName && p.id !== me ? ` · ${p.displayName}` : ""}
            </MenuItem>
          ))}
        </div>
      )}
    </Prop>
  );
}

/** The title field. Typing tokens over a task's title offers to apply them (FEAT-07); the typed title is saved as is first, so nothing is lost. */
function TitleInput({ task, occurrenceKey }: { task: Task; occurrenceKey: string | null }) {
  const [v, setV] = useState(task.title);
  const [offer, setOffer] = useState<ParsedTask | null>(null);
  const smartParse = useSettings((s) => s.settings.smartParse);
  useEffect(() => setV(task.title), [task.title]);
  const commit = () => {
    const title = v.trim();
    if (!title || title === task.title) return;
    updateTask(task.id, { title });
    const p = smartParse ? parseQuickAdd(title, new Date(), true, listNames()) : null;
    setOffer(p && p.chips.length ? p : null);
  };
  const apply = () => {
    if (!offer) return;
    const patch = tokenPatch(offer, task, { tagIds: ensureTags, listId: (n) => listByName(n)?.id });
    setOffer(null);
    void editTask(task.id, patch, occurrenceKey);
  };
  return (
    <div className="min-w-0 flex-1">
      <textarea
      aria-label="Title"
      value={v}
      rows={1}
      onChange={(e) => setV(e.target.value.replace(/\n/g, ""))}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          e.currentTarget.blur();
        }
      }}
      className={`field-sizing-content min-h-8 w-full resize-none bg-transparent font-[family-name:var(--font-head)] text-[length:var(--fs-xl)] font-semibold leading-[var(--lh-xl)] outline-none focus-visible:outline-none ${task.status !== "open" ? "text-muted line-through" : ""}`}
      />
      {offer && (
        <div role="group" aria-label="Apply tokens from the title" className="mt-1 flex flex-wrap items-center gap-1.5 text-[length:var(--fs-sm)]">
          <button type="button" onClick={apply} className="chip bg-accent-soft">
            Apply: {offer.chips.map((c) => c.text).join(", ")}
          </button>
          <button type="button" onClick={() => setOffer(null)} className="chip text-muted">
            Keep as text
          </button>
        </div>
      )}
    </div>
  );
}

function TagEditor({ task, tags }: { task: Task; tags: Record<string, { id: string; name: string }> }) {
  const [draft, setDraft] = useState("");
  const add = () => {
    const name = draft.replace(/^#/, "").trim();
    if (!name) return;
    updateTask(task.id, { tags: [...new Set([...task.tags, ...ensureTags([name])])] });
    setDraft("");
  };
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <Hash size={16} className="mr-1.5 text-muted" />
      {task.tags.map((id) =>
        tags[id] ? (
          <span key={id} className="chip">
            #{tags[id].name}
            <button type="button" aria-label={`Remove tag ${tags[id].name}`} onClick={() => updateTask(task.id, { tags: task.tags.filter((x) => x !== id) })} className="chip-x">
              <X size={11} />
            </button>
          </span>
        ) : null,
      )}
      <input
        list="momentum-tags"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && add()}
        onBlur={add}
        placeholder="Add tag"
        aria-label="Add tag"
        className="h-7 w-24 rounded-xs bg-transparent text-xs outline-none placeholder:text-muted focus-visible:shadow-[var(--focus-ring-input)]"
      />
      <datalist id="momentum-tags">
        {Object.values(tags).map((t) => (
          <option key={t.id} value={t.name} />
        ))}
      </datalist>
    </div>
  );
}

/** "Actual 45m vs estimate 30m" from the task's focus sessions (FEAT-11); nothing until it has some. */
function ActualTime({ taskId, estimate }: { taskId: string; estimate: number | null }) {
  const sessions = useFocus((s) => s.sessions);
  const text = useMemo(() => actualVsEstimate(actualMinutes(Object.values(sessions), taskId), estimate), [sessions, taskId, estimate]);
  return text && <span className="px-1 text-[length:var(--fs-sm)] tabular-nums text-muted">{text}</span>;
}

function Description({ task }: { task: Task }) {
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
  if (!editing && task.description)
    return (
      <div
        role="button"
        tabIndex={0}
        aria-label="Edit description"
        // A drag that selected text stays in read mode, so the selection stays visible and copyable (D361).
        onClick={(e) => !(e.target instanceof HTMLAnchorElement) && !!window.getSelection()?.isCollapsed && setEditing(true)}
        onKeyDown={(e) => e.key === "Enter" && setEditing(true)}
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
        className="field-sizing-content min-h-24 w-full resize-none rounded-control bg-transparent py-1 pl-[30px] pr-1 text-fg-2 outline-none placeholder:text-muted focus-visible:outline-none"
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

/** Open tasks waiting on this one (FEAT-21); finishing it frees them. */
function Blocking({ task }: { task: Task }) {
  const tasks = useData((s) => s.tasks);
  const waiters = useMemo(() => blockedBy(task.id, tasks), [task.id, tasks]);
  if (!waiters.length) return null;
  return (
    <section>
      <h3 className="t-label mb-1 mt-3 pl-0.5 text-muted">
        Blocking <span className="tabular-nums">{waiters.length}</span>
      </h3>
      <ul className="space-y-0.5">
        {waiters.map((w) => (
          <li key={w.id}>
            <button type="button" onClick={() => openTask(w.id)} className="flex h-[var(--row-compact)] w-full items-center gap-2 rounded-control px-2 text-left text-[length:var(--fs-sm)] hover:bg-surface-2">
              <Hourglass size={14} strokeWidth={1.75} className="shrink-0 text-muted" />
              <span className="truncate">{w.title}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Subtasks({ task }: { task: Task }) {
  const derived = useDerived();
  const kids = derived.childrenOf(task.id);
  const canNest = depthOf(task.id) < MAX_SUBTASK_DEPTH;
  return (
    <section>
      <h3 className="t-label mb-1 mt-3 pl-0.5 text-muted">
        Subtasks {kids.length > 0 && <span className="tabular-nums">{kids.filter((k) => k.task.status !== "open").length}/{kids.length}</span>}
      </h3>
      <Reorderable ids={kids.map((k) => k.task.id)} onMove={(id, to) => reorderTask(id, to, kids.map((k) => k.task.id))}>
        {kids.map((k) => (
          <SortableItem key={k.task.id} id={k.task.id} label={k.task.title}>
            <TaskCheckbox status={k.task.status} priority={k.task.priority} onToggle={() => toggleDone(k.task.id, k.key)} label={`Complete ${k.task.title}`} size={16} />
            <button type="button" onClick={() => openTask(k.task.id, k.key)} className={`flex-1 truncate text-left text-[length:var(--fs-sm)] ${k.task.status !== "open" ? "text-muted line-through" : ""}`}>
              {k.task.title}
            </button>
            <button type="button" aria-label={`Delete ${k.task.title}`} title="Delete subtask" onClick={() => void deleteTasks([k.task.id], k.key)} className="btn btn-ghost icon-btn size-6 text-muted opacity-0 hover:text-danger focus-visible:opacity-100 group-hover:opacity-100">
              <Trash2 size={14} strokeWidth={1.75} />
            </button>
          </SortableItem>
        ))}
      </Reorderable>
      {canNest ? (
        <InlineAdd defaults={{ parentId: task.id, listId: task.listId }} position="bottom" placeholder="+ Add subtask" label="Add subtask" className={addField} />
      ) : (
        <p className="mt-1 pl-0.5 text-[length:var(--fs-xs)] text-muted">Subtasks can nest up to {MAX_SUBTASK_DEPTH} levels.</p>
      )}
    </section>
  );
}

function Checklist({ task }: { task: Task }) {
  const [draft, setDraft] = useState("");
  const items = task.checklist;
  const set = (checklist: Task["checklist"]) => updateTask(task.id, { checklist });
  return (
    <section>
      <h3 className="t-label mb-1 mt-3 pl-0.5 text-muted">
        Checklist {items.length > 0 && <span className="tabular-nums">{items.filter((i) => i.done).length}/{items.length}</span>}
      </h3>
      <Reorderable ids={items.map((i) => i.id)} onMove={(id, to) => set(arrayMove(items, items.findIndex((i) => i.id === id), to))}>
        {items.map((it) => (
          <SortableItem key={it.id} id={it.id} label={it.title}>
            <button
              type="button"
              role="checkbox"
              aria-checked={it.done}
              aria-label={it.title}
              onClick={(e) => e.detail < 2 && set(items.map((x) => (x.id === it.id ? { ...x, done: !x.done } : x)))}
              className="check sm"
            >
              <Check strokeWidth={2.75} />
            </button>
            <input
              key={it.title}
              defaultValue={it.title}
              onBlur={(e) => (e.target.value.trim() ? e.target.value !== it.title : ((e.target.value = it.title), false)) && set(items.map((x) => (x.id === it.id ? { ...x, title: e.target.value } : x)))}
              className={`h-7 flex-1 bg-transparent text-[length:var(--fs-sm)] outline-none focus-visible:outline-none ${it.done ? "text-muted line-through" : ""}`}
              aria-label="Checklist item"
            />
            <button type="button" aria-label="Remove item" onClick={() => set(items.filter((x) => x.id !== it.id))} className="btn btn-ghost icon-btn size-6 text-muted opacity-0 focus-visible:opacity-100 group-hover:opacity-100">
              <X size={14} strokeWidth={1.75} />
            </button>
          </SortableItem>
        ))}
      </Reorderable>
      <input
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.nativeEvent.isComposing && draft.trim()) {
            set([...items, { id: uid(), title: draft.trim(), done: false }]);
            setDraft("");
          }
        }}
        placeholder="+ Add item"
        aria-label="Add checklist item"
        className={addField}
      />
    </section>
  );
}

/**
 * Drag-to-reorder for the drawer's subtasks and checklist. A DndContext of its own, so these
 * drags never reach the app's drop targets (lists, calendar, matrix).
 */
function Reorderable({ ids, onMove, children }: { ids: string[]; onMove: (id: string, toIndex: number) => void; children: ReactNode }) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const end = ({ active, over }: DragEndEvent) => {
    if (over && active.id !== over.id) onMove(String(active.id), ids.indexOf(String(over.id)));
  };
  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={end}>
      <SortableContext items={ids} strategy={verticalListSortingStrategy}>
        <ul className="space-y-0.5">{children}</ul>
      </SortableContext>
    </DndContext>
  );
}

/** A row with a grip handle (pointer or Space + arrows); the rest of the row stays clickable and editable. */
/** The "+ Add subtask" / "+ Add item" field: a quiet row that shows the input focus ring once focused. */

function SortableItem({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  const { setNodeRef, setActivatorNodeRef, attributes, listeners, transform, transition, isDragging, isOver, index, activeIndex } = useSortable({ id, transition: SORT_TRANSITION });
  return (
    <li
      ref={setNodeRef}
      style={{ transform: transform ? `translate3d(0, ${transform.y}px, 0)` : undefined, transition }}
      className={`anim-rise group relative flex h-[var(--row-compact)] items-center gap-2 rounded-control pr-1 hover:bg-surface-2 ${isDragging ? "z-10 bg-surface shadow-float" : ""}`}
    >
      <DropLine side={dropSide({ isOver, isDragging, index, activeIndex })} />
      <button
        ref={setActivatorNodeRef}
        type="button"
        {...attributes}
        {...listeners}
        aria-label={`Reorder ${label}`}
        title="Drag to reorder"
        className="grid h-6 w-4 shrink-0 cursor-grab touch-none place-items-center rounded-xs text-muted opacity-0 hover:text-fg focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-accent group-hover:opacity-100"
      >
        <GripVertical size={13} />
      </button>
      {children}
    </li>
  );
}

const ACTIVITY_TEXT: Record<Activity["kind"], string> = {
  created: "Created",
  completed: "Completed",
  reopened: "Reopened",
  wont_do: "Marked won't do",
  moved: "Moved to",
  scheduled: "Rescheduled",
  priority: "Priority set to",
  renamed: "Renamed to",
  restored: "Restored:",
  deleted: "Moved to the Trash",
  notes: "Notes edited",
  tags: "Tags changed",
  section: "Section changed",
  edited: "Edited",
};

function ActivityLog({ task }: { task: Task }) {
  const [items, setItems] = useState<Activity[]>([]);
  const [undone, setUndone] = useState(0);
  const me = useSync((s) => s.account);
  const byShare = useMembers((s) => s.byShare);
  const handleFor = (id: string) => Object.values(byShare).flat().find((p) => p.id === id)?.handle ?? null;
  useEffect(() => {
    let live = true;
    void loadActivity(task.id).then((a) => live && setItems(a));
    return () => void (live = false);
  }, [task.id, task.updatedAt, undone]);
  // Undo shows only where `undoChange` would succeed (a plain field change, nothing newer on those fields).
  const canUndo = (a: Activity) => planUndo(a, { task: taskToRow(task), entries: items, canEdit: canEdit(task.listId), hasChildren: false }).kind === "ok";
  const undo = async (a: Activity) => {
    await undoChange(a.id);
    setUndone((n) => n + 1);
  };
  return (
    <details className="mt-3">
      <summary className="t-label cursor-pointer rounded-xs pl-0.5 text-muted hover:text-fg">Activity</summary>
      <ul className="mt-2 space-y-1 pl-0.5 text-[length:var(--fs-sm)] text-muted">
        {items.filter((a) => a.kind !== "created").map((a) => (
          <li key={a.id}>
            <span className="tabular-nums">{format(new Date(a.at), "MMM d, HH:mm")}</span> · {ACTIVITY_TEXT[a.kind]} {a.detail}
            {entrySource(a, me, handleFor) && <> · {entrySource(a, me, handleFor)}</>}
            {a.log?.undoneAt && " · Undone"}
            {canUndo(a) && (
              <button type="button" onClick={() => void undo(a)} className="ml-2 rounded-xs text-accent-text hover:underline">
                Undo
              </button>
            )}
          </li>
        ))}
        <li>
          <span className="tabular-nums">{format(new Date(task.createdAt), "MMM d, HH:mm")}</span> · Created
        </li>
      </ul>
    </details>
  );
}

const waitingText = (t: Task, tasks: Record<string, Task>) =>
  t.waiting?.kind === "person"
    ? `Waiting for ${t.waiting.who} · ${relativeDayLabel(t.waiting.followUp, todayLocal())}`
    : t.waiting?.kind === "task"
      ? `Waiting on “${tasks[t.waiting.taskId]?.title ?? "a deleted task"}”`
      : "";
