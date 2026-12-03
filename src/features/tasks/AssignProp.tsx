import { MenuItem } from "../../components/ui/Popover";
import { type Task } from "../../domain/types";
import { updateTask } from "../../stores/data";
import { assignable } from "../../domain/assignee";
import { useSync } from "../../lib/sync/engine";
import { canEdit } from "../../stores/data";
import { useAssigneeLabel, useListPeople } from "../../stores/members";
import { Prop, PROP_BOX, PROP_LABEL } from "./DrawerProp";

/** "Assign to" (D366): only for a task in a shared list; editors and the owner can be picked, viewers only read it. */
export function AssignProp({ task: t }: { task: Task }) {
  const { shared, people } = useListPeople(t.listId);
  const me = useSync((s) => s.account);
  const label = useAssigneeLabel(t.assigneeId);
  if (!shared) return null;
  const text = !t.assigneeId ? "Unassigned" : label === "You" ? "You" : label ? `@${label}` : "Someone";
  if (!canEdit(t.listId))
    return t.assigneeId ? (
      <div className={PROP_BOX}>
        <dt className={PROP_LABEL}>Assign to</dt>
        <dd className="m-0 font-medium" aria-label={`Assigned to: ${text}`}>{text}</dd>
      </div>
    ) : null;
  return (
    <Prop label="Assign to" text={text} value={t.assigneeId ? text : null}>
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
