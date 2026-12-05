import { Ban, Check, ChevronRight, Copy, FastForward, Hourglass, MoreHorizontal, Pin, Send, Timer, Trash2, X } from "lucide-react";
import { skipMissedWithUndo } from "./taskMenu";
import { useEffect, useState } from "react";
import { Dialog, IconButton } from "../../components/ui/Dialog";
import { MenuItem, Popover, useMenu } from "../../components/ui/Popover";
import { TaskCheckbox } from "../../components/ui/TaskCheckbox";
import { missedKeys, scheduleForKey, summarizeSchedule } from "../../domain/recurrence";
import { PRIORITIES, PRIORITY_LABEL, PRIORITY_VAR, type Task } from "../../domain/types";
import { canEdit, duplicateTask, updateTask, useData } from "../../stores/data";
import { selectFocusTask } from "../../stores/focus";
import { dueIn } from "../../domain/courseStats";
import { useSettings } from "../../stores/settings";
import { useSocial } from "../../stores/social";
import { closeDrawer, go, openTask, useUi } from "../../stores/ui";
import { openSend } from "../friends/friendsUi";
import { confirmShareMove } from "../friends/moveGuard";
import { deleteTasks, editTask, setWontDo, toggleDone } from "./actions";
import { DeadlineEditor, DurationEditor, WaitingEditor } from "./PlanningEditors";
import { ScheduleEditor } from "./ScheduleEditor";
import { TaskComments } from "./TaskComments";
import { durationMinutes, formatMinutes, relativeDayLabel, todayLocal } from "../../domain/dates";
import { deadlinePassed } from "../../domain/taskViews";
import { useDerived } from "./selectors";
import { DrawerPlan } from "./DrawerPlan";
import { StudyControl } from "./StudyControl";
import { Prop } from "./DrawerProp";
import { AssignProp } from "./AssignProp";
import { TitleInput } from "./TitleInput";
import { TagEditor } from "./TagEditor";
import { ActualTime } from "./ActualTime";
import { Description } from "./DescriptionField";
import { Blocking } from "./Blocking";
import { Subtasks } from "./Subtasks";
import { Checklist } from "./Checklist";
import { ActivityLog } from "./ActivityLog";

/** Closing blurs first, so a draft in the title, notes or a checklist item commits on its onBlur instead of being lost (UI-06). */
const closeSaving = () => {
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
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
      className={`layer layer-raised ${side === "right" ? "vt-drawer-right right-2" : "vt-drawer-left left-2"} absolute bottom-2 top-2 z-40 flex w-[clamp(360px,36vw,460px)] max-w-[calc(100%-1rem)] flex-col overflow-hidden rounded-panel shadow-float max-[719px]:inset-0 max-[719px]:w-full max-[719px]:max-w-full max-[719px]:rounded-none`}
      onKeyDown={(e) => {
        if (e.key === "Escape" && !(e.target instanceof HTMLTextAreaElement)) {
          e.preventDefault();
          e.stopPropagation();
          closeSaving();
        }
      }}
    >
      <DrawerBody task={task} occurrenceKey={drawer.key} />
    </aside>
  );
}

type DrawerTab = "checklist" | "notes" | "comments" | "activity";

function DrawerBody({ task: t, occurrenceKey }: { task: Task; occurrenceKey: string | null }) {
  const derived = useDerived();
  useSocial((s) => s.shares);
  const editable = canEdit(t.listId);
  const lists = useData((s) => s.lists);
  const tags = useData((s) => s.tags);
  const parent = useData((s) => (t.parentId ? s.tasks[t.parentId] : undefined));
  const section = useData((s) => (t.sectionId ? s.sections[t.sectionId] : undefined));
  const vm = derived.byId.get(t.id);
  const key = occurrenceKey ?? vm?.key ?? null;
  const shown = t.recurrence && key ? scheduleForKey(t.schedule, key) : (vm?.schedule ?? t.schedule);
  const set = (patch: Partial<Task>) => updateTask(t.id, patch);
  const tasksById = useData((s) => s.tasks);
  const more = useMenu();
  const kids = derived.childrenOf(t.id);
  // Open on what the task has: its checklist or subtasks, else its notes.
  const [tab, setTab] = useState<DrawerTab>(t.checklist.length || kids.length || !t.description ? "checklist" : "notes");

  const list = lists[t.listId];
  const today = todayLocal();
  const missed = t.status === "open" ? missedKeys(t, today).length : 0;
  const icon = (I: typeof Pin) => <I size={16} strokeWidth={1.75} />;
  const minutes = durationMinutes(shown) ?? t.durationMin;
  const schedulePop = () => (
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
  );
  const checklistDone = t.checklist.filter((c) => c.done).length;
  const tabs: { id: DrawerTab; label: string }[] = [
    { id: "checklist", label: t.checklist.length ? `Checklist · ${checklistDone} of ${t.checklist.length}` : kids.length ? `Subtasks · ${kids.filter((k) => k.task.status !== "open").length} of ${kids.length}` : "Checklist" },
    { id: "notes", label: "Notes" },
    { id: "comments", label: "Comments" },
    { id: "activity", label: "Activity" },
  ];
  return (
    <>
      <header className="flex h-12 shrink-0 items-center gap-0.5 pl-5 pr-2.5">
        <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1 text-[length:var(--fs-sm)] text-muted">
          <span className="truncate">{list?.name}</span>
          {section && (
            <>
              <ChevronRight size={14} className="shrink-0" aria-hidden />
              <span className="truncate">{section.name}</span>
            </>
          )}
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
        <IconButton buttonRef={more.anchor} className="btn-sm" label="More" onClick={more.toggle}>
          {icon(MoreHorizontal)}
        </IconButton>
        {more.open && (
          <Popover anchor={more.anchor} onClose={more.close} align="end">
            <MenuItem icon={icon(Pin)} active={t.pinned} onSelect={() => (more.close(), set({ pinned: !t.pinned }))}>
              {t.pinned ? "Unpin" : "Pin"}
            </MenuItem>
            {editable && (
              <MenuItem icon={icon(Copy)} onSelect={() => (more.close(), duplicateTask(t.id))}>
                Duplicate
              </MenuItem>
            )}
            {editable && missed > 0 && (
              <MenuItem icon={icon(FastForward)} onSelect={() => (more.close(), skipMissedWithUndo(t.id))}>
                Skip {missed} missed to today
              </MenuItem>
            )}
            <MenuItem icon={icon(Send)} onSelect={() => (more.close(), openSend(t.id))}>
              Send to friend
            </MenuItem>
            {editable && (
              <MenuItem icon={icon(Ban)} active={t.status === "wont_do"} onSelect={() => (more.close(), setWontDo(t.id, key))}>
                {t.status === "wont_do" ? "Reopen" : "Won't do"}
              </MenuItem>
            )}
            {editable && (
              <MenuItem danger icon={icon(Trash2)} onSelect={() => (more.close(), void deleteTasks([t.id], key))}>
                Delete
              </MenuItem>
            )}
          </Popover>
        )}
        <IconButton className="btn-sm" label="Close" onClick={closeSaving}>
          {icon(X)}
        </IconButton>
      </header>

      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-[22px] pb-4 max-[719px]:px-[var(--gutter)] anim-stagger [&>*]:shrink-0">
        <div className="flex items-start gap-3">
          <div className={`pt-1.5 ${editable ? "" : "pointer-events-none opacity-60"}`}>
            <TaskCheckbox status={t.status} priority={t.priority} onToggle={() => editable && toggleDone(t.id, key)} label="Complete" />
          </div>
          {editable ? (
            <TitleInput task={t} occurrenceKey={key} />
          ) : (
            <div className={`min-h-8 min-w-0 flex-1 text-[length:var(--fs-xl)] font-semibold leading-[var(--lh-xl)] ${t.status !== "open" ? "text-muted line-through" : ""}`}>{t.title}</div>
          )}
        </div>

        {/* Properties: every one shown, in boxes two to a row when the panel is wide enough; each opens its editor. */}
        <div className="@container">
          <dl className="m-0 grid grid-cols-1 gap-2 @[480px]:grid-cols-2">
            {!parent && (
              <Prop label="Course" text={list?.name ?? "None"} disabled={!editable} value={list ? <><span aria-hidden className="size-[7px] rounded-[2px]" style={{ background: list.color ?? "var(--border-strong)" }} />{list.name}</> : null}>
                {(close) => (
                  <div role="menu" className="max-h-64 min-w-44 overflow-y-auto">
                    {Object.values(lists)
                      .filter((l) => ((!l.archived && canEdit(l.id)) || l.id === t.listId))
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
            <Prop
              label="Due"
              text={t.deadline ? `by ${relativeDayLabel(t.deadline, today)}` : "None"}
              disabled={!editable}
              value={t.deadline ? <span className={deadlinePassed(t, today) ? "text-danger" : ""}>{relativeDayLabel(t.deadline, today)}</span> : null}
              hint={t.deadline ? dueIn(t.deadline, today) : undefined}
            >
              {(close) => (
                <div className="p-3">
                  <DeadlineEditor value={t.deadline} onChange={(deadline, done) => (set({ deadline }), done && close())} />
                </div>
              )}
            </Prop>
            <Prop
              label="Length"
              text={minutes ? formatMinutes(minutes) : "None"}
              disabled={!editable}
              value={minutes ? <span className="shrink-0 whitespace-nowrap tabular-nums">{formatMinutes(minutes)}</span> : null}
              hint={<ActualTime taskId={t.id} estimate={minutes} />}
            >
              {() => (
                <div className="p-3">
                  <DurationEditor value={t.durationMin} timedMinutes={durationMinutes(shown)} onChange={(durationMin) => set({ durationMin })} />
                </div>
              )}
            </Prop>
            <Prop label="Scheduled" text={summarizeSchedule(shown, null)} disabled={!editable} value={shown.kind !== "none" ? summarizeSchedule(shown, null) : null}>
              {schedulePop}
            </Prop>
            <Prop
              label="Priority"
              text={PRIORITY_LABEL[t.priority]}
              disabled={!editable}
              value={t.priority ? <><span aria-hidden className="size-2 rounded-full" style={{ background: PRIORITY_VAR[t.priority] }} />{PRIORITY_LABEL[t.priority]}</> : null}
            >
              {(close) => (
                <div role="menu" aria-label="Priority">
                  {[...PRIORITIES].reverse().map((p) => (
                    <MenuItem key={p} active={t.priority === p} icon={<span aria-hidden className="size-2 rounded-full" style={{ background: p ? PRIORITY_VAR[p] : "var(--border-strong)" }} />} onSelect={() => (set({ priority: p }), close())}>
                      {PRIORITY_LABEL[p]}
                    </MenuItem>
                  ))}
                </div>
              )}
            </Prop>
            <Prop label="Repeats" text={t.recurrence ? summarizeSchedule(shown, t.recurrence.rule) : "No"} disabled={!editable} value={t.recurrence ? summarizeSchedule(shown, t.recurrence.rule) : <span className="text-fg-2">No</span>}>
              {schedulePop}
            </Prop>
            <Prop
              label="Waiting for"
              text={t.waiting ? waitingText(t, tasksById) : "None"}
              disabled={!editable}
              value={t.waiting ? <><Hourglass size={14} strokeWidth={1.75} />{waitingText(t, tasksById)}</> : null}
            >
              {(close) => (
                <div className="p-3">
                  <WaitingEditor task={t} onChange={(waiting) => (set({ waiting }), close())} />
                </div>
              )}
            </Prop>
            <AssignProp task={t} />
            <Prop
              label="Tags"
              text={t.tags.length ? t.tags.map((id) => tags[id]?.name).filter(Boolean).map((n) => `#${n}`).join(" ") : "None"}
              value={t.tags.length ? t.tags.map((id) => tags[id] && `#${tags[id].name}`).filter(Boolean).join(" ") : null}
            >
              {() => (
                <div className="w-72 max-w-full p-3">
                  <TagEditor task={t} tags={tags} />
                </div>
              )}
            </Prop>
          </dl>
        </div>

        <DrawerPlan task={t} shown={shown} occurrenceKey={key} />
        <StudyControl task={t} />

        <div role="tablist" aria-label="Task sections" className="flex gap-4 border-b border-border" onKeyDown={(e) => {
          const i = tabs.findIndex((x) => x.id === tab);
          const next = e.key === "ArrowRight" ? tabs[(i + 1) % tabs.length] : e.key === "ArrowLeft" ? tabs[(i + tabs.length - 1) % tabs.length] : null;
          if (!next) return;
          e.preventDefault();
          setTab(next.id);
          requestAnimationFrame(() => document.getElementById(`drawer-tab-${next.id}`)?.focus());
        }}>
          {tabs.map((x) => (
            <button
              key={x.id}
              id={`drawer-tab-${x.id}`}
              type="button"
              role="tab"
              aria-selected={tab === x.id}
              aria-controls="drawer-tabpanel"
              tabIndex={tab === x.id ? 0 : -1}
              onClick={() => setTab(x.id)}
              className={`-mb-px h-9 whitespace-nowrap border-b-2 text-[length:var(--fs-sm)] tabular-nums outline-none focus-visible:rounded-xs focus-visible:ring-2 focus-visible:ring-accent-text ${tab === x.id ? "border-fg font-semibold text-fg" : "border-transparent font-medium text-fg-2 hover:text-fg"}`}
            >
              {x.label}
            </button>
          ))}
        </div>
        <div id="drawer-tabpanel" role="tabpanel" aria-labelledby={`drawer-tab-${tab}`} className="flex flex-col gap-2">
          {tab === "checklist" && (
            <div className={editable ? "flex flex-col gap-2" : "pointer-events-none flex flex-col gap-2 opacity-80"}>
              <Checklist task={t} />
              <Subtasks task={t} />
              <Blocking task={t} />
            </div>
          )}
          {tab === "notes" && <Description task={t} readOnly={!editable} />}
          {tab === "comments" && <TaskComments task={t} />}
          {tab === "activity" && <ActivityLog task={t} />}
        </div>
      </div>

      <footer className="flex shrink-0 justify-end gap-2 border-t border-border px-[22px] py-3.5">
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => {
            selectFocusTask(t.id);
            go("focus");
          }}
        >
          <Timer size={16} strokeWidth={1.75} /> Focus on this
        </button>
        {editable && (
          <button type="button" className="btn btn-primary" onClick={() => toggleDone(t.id, key)}>
            <Check size={16} strokeWidth={2} /> {t.status === "open" ? "Mark done" : "Reopen"}
          </button>
        )}
      </footer>
    </>
  );
}

const waitingText = (t: Task, tasks: Record<string, Task>) =>
  t.waiting?.kind === "person"
    ? `Waiting for ${t.waiting.who} · ${relativeDayLabel(t.waiting.followUp, todayLocal())}`
    : t.waiting?.kind === "task"
      ? `Waiting on “${tasks[t.waiting.taskId]?.title ?? "a deleted task"}”`
      : "";
