import { ChevronRight } from "lucide-react";
import { useMemo } from "react";
import { courseStats, daysText } from "../../domain/courseStats";
import { currentBlocks } from "../../domain/autoPlan";
import { formatMinutes, relativeDayLabel, todayLocal } from "../../domain/dates";
import type { TaskList } from "../../domain/types";
import { vocab } from "../../domain/weekFill";
import { useData } from "../../stores/data";
import { useFocus } from "../../stores/focus";
import { usePlan } from "../../stores/plan";
import { useSettings } from "../../stores/settings";
import { openTask } from "../../stores/ui";

/** "Courses > CHEM 201": the crumb over a course page (v2, mock 08). The word follows what the user's week is filled with. */
export function CourseCrumb({ list }: { list: TaskList }) {
  const word = useSettings((s) => vocab(s.settings.weekFill).lists);
  return (
    <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 pb-1 text-[length:var(--fs-sm)] text-muted">
      <span>{word}</span>
      <ChevronRight size={14} strokeWidth={1.75} aria-hidden />
      <span className="font-medium text-fg">{list.name}</span>
    </nav>
  );
}

/** Next deadline, studied this week against planned, and the next exam: what the course knows about itself. */
export function CourseStats({ list }: { list: TaskList }) {
  const tasks = useData((s) => s.tasks);
  const blocks = usePlan((s) => s.blocks);
  const sessions = useFocus((s) => s.sessions);
  const weekStart = useSettings((s) => s.settings.weekStart);
  const today = todayLocal();
  const s = useMemo(
    () => courseStats({ listId: list.id, tasks, plan: currentBlocks(Object.values(blocks)), sessions: Object.values(sessions), today, weekStart }),
    [list.id, tasks, blocks, sessions, today, weekStart],
  );
  const cards: { label: string; value: string; onClick?: () => void }[] = [
    { label: "Next deadline", value: s.nextDeadline ? `${s.nextDeadline.task.title} · ${relativeDayLabel(s.nextDeadline.date, today)}` : "None", onClick: s.nextDeadline ? () => openTask(s.nextDeadline!.task.id) : undefined },
    { label: "Studied this week", value: s.plannedMin ? `${formatMinutes(s.studiedMin)} of ${formatMinutes(s.plannedMin)}` : formatMinutes(s.studiedMin) },
    { label: "Next exam", value: s.nextExam ? `${s.nextExam.task.title} · ${relativeDayLabel(s.nextExam.date, today)} · ${daysText(s.nextExam.days)}` : "None", onClick: s.nextExam ? () => openTask(s.nextExam!.task.id) : undefined },
  ];
  // A plain list with nothing due and no study time gets no strip (tier 1 stays calm, D385).
  if (!s.nextDeadline && !s.nextExam && !s.plannedMin && !s.studiedMin) return null;
  return (
    <div className="grid grid-cols-3 gap-2.5 max-[719px]:grid-cols-1" aria-label="This course">
      {cards.map((c) => {
        const body = (
          <>
            <span className="text-[length:var(--fs-xs)] text-muted">{c.label}</span>
            <span className="truncate text-[length:var(--fs-lg)] font-semibold tabular-nums tracking-[-0.01em]">{c.value}</span>
          </>
        );
        const cls = "flex min-w-0 flex-col gap-1 rounded-card border border-border px-3.5 py-3 text-left";
        return c.onClick ? (
          <button key={c.label} type="button" onClick={c.onClick} className={`${cls} hover:bg-surface-2`}>
            {body}
          </button>
        ) : (
          <div key={c.label} className={cls}>
            {body}
          </div>
        );
      })}
    </div>
  );
}
