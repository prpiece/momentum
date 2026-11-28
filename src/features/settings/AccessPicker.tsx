import { Segmented } from "../../components/ui/Segmented";
import { Switch } from "../../components/ui/Switch";
import { levelOf, LEVELS, narrower, withLevel, withToggle, type AgentGrant, type AgentScope } from "../../domain/agentPermissions";

export type Access = { scopes: AgentScope[]; confirmDelete: boolean };

function Toggle({ label, hint, checked, onChange }: { label: string; hint: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <div className="min-w-0">
        <div className="text-[length:var(--fs-sm)] font-medium">{label}</div>
        <div className="text-[length:var(--fs-xs)] text-muted">{hint}</div>
      </div>
      <Switch checked={checked} onChange={onChange} label={label} />
    </div>
  );
}

/**
 * What a connection may do (D379): Read only / Add tasks / Edit tasks, plus Calendar and Delete. `max` limits the
 * choices to narrowing (remote agents, D372), and hides "Ask before deleting", which only the agent's sign-in sets.
 */
export function AccessPicker({ name, kind, access, onChange, max }: { name: string; kind: AgentGrant["kind"]; access: { scopes: readonly AgentScope[]; confirmDelete: boolean }; onChange: (a: Access) => void; max?: readonly AgentScope[] }) {
  const { scopes, confirmDelete } = access;
  const can = (next: AgentScope[]) => !max || narrower(next, max);
  const set = (next: AgentScope[]) => onChange({ scopes: next, confirmDelete });
  const toggle = (s: "calendar" | "delete", label: string, hint: string) => {
    const on = scopes.includes(s);
    return can(withToggle(scopes, s, !on)) ? <Toggle label={label} hint={hint} checked={on} onChange={(v) => set(withToggle(scopes, s, v))} /> : null;
  };
  return (
    <div className="space-y-3">
      <Segmented
        name={`${name}-level`}
        label={`What ${name} may do`}
        value={levelOf(scopes)}
        options={LEVELS.map((l) => ({ ...l, disabled: !can(withLevel(scopes, l.value, kind)) }))}
        onChange={(l) => set(withLevel(scopes, l, kind))}
      />
      {toggle("calendar", "Calendar", "See your calendar events.")}
      {toggle("delete", "Delete", "Move tasks to the Trash. Includes editing.")}
      {scopes.includes("delete") && !max && (
        <Toggle label="Ask before deleting" hint="Each delete waits for your approval. Changes to more than five tasks always ask." checked={confirmDelete} onChange={(v) => onChange({ scopes: [...scopes], confirmDelete: v })} />
      )}
    </div>
  );
}
