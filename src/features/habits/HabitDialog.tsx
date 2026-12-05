import { AppIcon, IconPicker } from "../../components/ui/AppIcon";
import { X } from "lucide-react";
import { useMemo, useState } from "react";
import { Button, Dialog } from "../../components/ui/Dialog";
import { ColorField } from "../../components/ui/ColorField";
import { ACCENT_PRESETS } from "../../domain/color";
import { isBuild, type Habit, type HabitFrequency, type HabitGoal } from "../../domain/habits";
import { addGroup, addHabit, updateHabit, useHabits } from "../../stores/habits";
import { setBuddies } from "../../lib/sync/social";
import { useSocial } from "../../stores/social";
import { attempt } from "../friends/attempt";
import { BuddyPicker } from "../friends/BuddyPicker";

const DAYS = ["S", "M", "T", "W", "T", "F", "S"];
const field = "input";
const KINDS = [
  ["build", "Build a habit", { kind: "once" }],
  ["limit", "Limit something", { kind: "limit", cap: 5, unit: "minutes" }],
  ["quit", "Quit something", { kind: "quit" }],
] as const satisfies readonly (readonly [string, string, HabitGoal])[];
const LIMIT_UNITS = ["times", "minutes", "hours"];
const PLACEHOLDER = { build: "e.g. Drink water", limit: "e.g. Instagram", quit: "e.g. Smoking" };

export function HabitDialog({ habit, onClose }: { habit?: Habit; onClose: () => void }) {
  const groupMap = useHabits((s) => s.groups);
  const groups = useMemo(() => Object.values(groupMap).sort((a, b) => a.sortOrder - b.sortOrder), [groupMap]);
  const [name, setName] = useState(habit?.name ?? "");
  const [icon, setIcon] = useState(habit?.icon ?? "check");
  const [color, setColor] = useState(habit?.color ?? ACCENT_PRESETS[0].hex);
  const [goal, setGoal] = useState<HabitGoal>(habit?.goal ?? { kind: "once" });
  const [targetDraft, setTargetDraft] = useState(() => (habit?.goal.kind === "count" || habit?.goal.kind === "amount" ? String(habit.goal.target) : "8"));
  const [capDraft, setCapDraft] = useState(() => (habit?.goal.kind === "limit" ? String(habit.goal.cap) : "5"));
  const [freq, setFreq] = useState<HabitFrequency>(habit?.frequency ?? { kind: "daily" });
  const [perWeekDraft, setPerWeekDraft] = useState(() => (habit?.frequency.kind === "perWeek" ? String(habit.frequency.count) : "3"));
  const [reminders, setReminders] = useState<string[]>(habit?.reminders ?? []);
  const [reminderDraft, setReminderDraft] = useState("");
  const [groupId, setGroupId] = useState<string | null>(habit?.groupId ?? null);
  const [newGroup, setNewGroup] = useState("");
  const mine = useSocial((s) => s.myBuddies).filter((b) => b.habitId === habit?.id);
  const [buddies, setBuddyIds] = useState<string[]>(() => mine.map((b) => b.buddyId));
  const [nudges, setNudges] = useState(() => mine.every((b) => b.nudges));

  const clampTarget = (s: string) => {
    const n = Number(s);
    return Number.isFinite(n) ? Math.min(100_000, Math.max(0.1, n)) : 1;
  };
  const clampCap = (s: string) => {
    const n = Number(s);
    return Number.isFinite(n) ? Math.min(100_000, Math.max(0, n)) : 0;
  };
  const clampPerWeek = (s: string) => {
    const n = Math.round(Number(s));
    return Number.isFinite(n) ? Math.min(7, Math.max(1, n)) : 1;
  };

  const build = isBuild({ goal });
  const kind = goal.kind === "limit" || goal.kind === "quit" ? goal.kind : "build";
  const pickKind = (k: (typeof KINDS)[number]) => {
    if (k[0] === kind) return;
    setGoal(k[2]);
    if (k[2].kind === "limit") setCapDraft(String(k[2].cap));
    if (k[0] !== "build" && freq.kind === "perWeek") setFreq({ kind: "daily" }); // avoid-habits have no weekly target
  };

  const save = () => {
    if (!name.trim()) return;
    const finalGoal: HabitGoal =
      goal.kind === "count" || goal.kind === "amount"
        ? { ...goal, target: clampTarget(targetDraft) }
        : goal.kind === "limit"
          ? { ...goal, cap: clampCap(capDraft) }
          : goal;
    const finalFreq: HabitFrequency = freq.kind === "perWeek" ? { kind: "perWeek", count: clampPerWeek(perWeekDraft) } : freq;
    const gid = newGroup.trim() ? addGroup(newGroup.trim()).id : groupId;
    const data = { name: name.trim(), icon, color, goal: finalGoal, frequency: finalFreq, reminders: build ? reminders : [], groupId: gid };
    if (habit) {
      updateHabit(habit.id, data);
      const before = mine.map((b) => b.buddyId).sort().join();
      if (before !== [...buddies].sort().join() || (buddies.length > 0 && nudges !== mine.every((b) => b.nudges))) void attempt(() => setBuddies(habit.id, buddies, nudges));
    } else addHabit(data);
    onClose();
  };

  return (
    <Dialog label={habit ? "Edit habit" : "New habit"} onClose={onClose} width="max-w-lg">
      <form
        className="space-y-5 p-6"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <h2 className="t-heading">{habit ? "Edit habit" : "New habit"}</h2>
        <div className="input-wrap h-[var(--control-lg)]">
          <AppIcon name={icon} size={20} color={color} />
          <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder={PLACEHOLDER[kind]} aria-label="Name" />
        </div>

        <IconPicker value={icon} onChange={(k) => k && setIcon(k)} color={color} />

        <ColorField value={color} onChange={setColor} />

        <fieldset>
          <legend className="mb-1.5 t-label text-muted">Type</legend>
          <div className="flex gap-1.5">
            {KINDS.map((k) => (
              <button key={k[0]} type="button" aria-pressed={kind === k[0]} onClick={() => pickKind(k)} className={`h-8 flex-1 rounded-control text-xs ${kind === k[0] ? "bg-fg text-bg" : "bg-surface-2 text-fg-2"}`}>
                {k[1]}
              </button>
            ))}
          </div>
        </fieldset>

        {goal.kind === "limit" && (
          <fieldset className="space-y-2">
            <legend className="mb-1.5 t-label text-muted">Daily limit</legend>
            <div className="flex flex-wrap items-center gap-2 text-sm">
              At most
              <input
                type="number"
                min={0}
                max={100000}
                step="any"
                value={capDraft}
                onChange={(e) => setCapDraft(e.target.value)}
                onBlur={() => {
                  const cap = clampCap(capDraft);
                  setCapDraft(String(cap));
                  setGoal({ ...goal, cap });
                }}
                aria-label="Daily limit"
                className={`${field} w-20`}
              />
              <input value={goal.unit} onChange={(e) => setGoal({ ...goal, unit: e.target.value.slice(0, 20) })} placeholder="unit" aria-label="Unit" className={`${field} w-28`} />
              a day
            </div>
            <div className="flex gap-1.5" role="group" aria-label="Common units">
              {LIMIT_UNITS.map((u) => (
                <button key={u} type="button" aria-pressed={goal.unit === u} onClick={() => setGoal({ ...goal, unit: u })} className={`h-7 rounded-control px-3 text-xs ${goal.unit === u ? "bg-accent-soft font-semibold text-fg" : "bg-surface-2 text-fg-2"}`}>
                  {u}
                </button>
              ))}
            </div>
            <p className="text-xs text-muted">Log what you use each day. Days you log nothing count as success.</p>
          </fieldset>
        )}
        {goal.kind === "quit" && <p className="text-xs text-muted">Every day counts as a win until you log a slip.</p>}

        {build && (
        <fieldset className="space-y-2">
          <legend className="mb-1.5 t-label text-muted">Goal</legend>
          <div className="flex gap-1.5">
            {(
              [
                ["once", "Complete once"],
                ["count", "Count up"],
                ["amount", "Enter amount"],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                aria-pressed={goal.kind === k}
                onClick={() => {
                  if (k === "once") return setGoal({ kind: "once" });
                  const nextTarget = goal.kind === "count" || goal.kind === "amount" ? clampTarget(targetDraft) : k === "count" ? 8 : 5;
                  setTargetDraft(String(nextTarget));
                  setGoal({ kind: k, target: nextTarget, unit: goal.kind === "count" || goal.kind === "amount" ? goal.unit : k === "count" ? "times" : "km", period: goal.kind === "count" || goal.kind === "amount" ? goal.period : "day" });
                }}
                className={`h-8 flex-1 rounded-control text-xs ${goal.kind === k ? "bg-fg text-bg" : "bg-surface-2 text-fg-2"}`}
              >
                {label}
              </button>
            ))}
          </div>
          {(goal.kind === "count" || goal.kind === "amount") && (
            <div className="flex items-center gap-2 text-sm">
              Target
              <input
                type="number"
                min={0.1}
                max={100000}
                step="any"
                value={targetDraft}
                onChange={(e) => setTargetDraft(e.target.value)}
                onBlur={() => {
                  const target = clampTarget(targetDraft);
                  setTargetDraft(String(target));
                  setGoal({ ...goal, target });
                }}
                aria-label="Target"
                className={`${field} w-20`}
              />
              <input value={goal.unit} onChange={(e) => setGoal({ ...goal, unit: e.target.value.slice(0, 20) })} placeholder="unit" aria-label="Unit" className={`${field} w-28`} />
              <select aria-label="Period" value={goal.period} onChange={(e) => setGoal({ ...goal, period: e.target.value === "week" ? "week" : "day" })} className={`${field} w-auto`}>
                <option value="day">per day</option>
                <option value="week">per week</option>
              </select>
            </div>
          )}
        </fieldset>
        )}

        <fieldset className="space-y-2">
          <legend className="mb-1.5 t-label text-muted">Frequency</legend>
          <div className="flex gap-1.5">
            {(
              [
                ["daily", "Every day"],
                ["weekdays", "Specific days"],
                ["perWeek", "Times per week"],
              ] as const
            )
              .filter(([k]) => build || k !== "perWeek")
              .map(([k, label]) => (
              <button
                key={k}
                type="button"
                aria-pressed={freq.kind === k}
                onClick={() => {
                  if (k === "perWeek") setPerWeekDraft("3");
                  setFreq(k === "daily" ? { kind: "daily" } : k === "weekdays" ? { kind: "weekdays", days: [1, 2, 3, 4, 5] } : { kind: "perWeek", count: 3 });
                }}
                className={`h-8 flex-1 rounded-control text-xs ${freq.kind === k ? "bg-fg text-bg" : "bg-surface-2 text-fg-2"}`}
              >
                {label}
              </button>
            ))}
          </div>
          {freq.kind === "weekdays" && (
            <div className="flex gap-1">
              {DAYS.map((d, i) => (
                <button
                  key={i}
                  type="button"
                  aria-pressed={freq.days.includes(i)}
                  aria-label={["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][i]}
                  onClick={() => {
                    const days = freq.days.includes(i) ? freq.days.filter((x) => x !== i) : [...freq.days, i];
                    if (days.length) setFreq({ kind: "weekdays", days });
                  }}
                  className={`size-8 rounded-full text-xs font-semibold ${freq.days.includes(i) ? "bg-fg text-bg" : "bg-surface-2 text-fg-2"}`}
                >
                  {d}
                </button>
              ))}
            </div>
          )}
          {freq.kind === "perWeek" && (
            <div className="flex items-center gap-2 text-sm">
              <input
                type="number"
                min={1}
                max={7}
                value={perWeekDraft}
                onChange={(e) => setPerWeekDraft(e.target.value)}
                onBlur={() => {
                  const count = clampPerWeek(perWeekDraft);
                  setPerWeekDraft(String(count));
                  setFreq({ kind: "perWeek", count });
                }}
                aria-label="Times per week"
                className={`${field} w-16`}
              />
              times a week
            </div>
          )}
        </fieldset>

        {build && (
        <fieldset>
          <legend className="mb-1.5 t-label text-muted">Reminders</legend>
          <div className="flex flex-wrap items-center gap-1.5">
            {reminders.map((r) => (
              <span key={r} className="inline-flex items-center gap-1 rounded-full bg-accent-soft py-0.5 pl-2.5 pr-1 tabular-nums text-xs">
                {r}
                <button type="button" aria-label={`Remove ${r}`} onClick={() => setReminders(reminders.filter((x) => x !== r))} className="rounded-full p-0.5 hover:bg-surface-2">
                  <X size={11} />
                </button>
              </span>
            ))}
            <input
              type="time"
              aria-label="Add reminder time"
              value={reminderDraft}
              onChange={(e) => setReminderDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && reminderDraft) {
                  e.preventDefault();
                  if (!reminders.includes(reminderDraft)) setReminders([...reminders, reminderDraft].sort());
                  setReminderDraft("");
                }
              }}
              className={`${field} h-8`}
            />
            <button
              type="button"
              disabled={!reminderDraft || reminders.includes(reminderDraft)}
              onClick={() => {
                if (reminderDraft && !reminders.includes(reminderDraft)) setReminders([...reminders, reminderDraft].sort());
                setReminderDraft("");
              }}
              className="btn btn-secondary btn-sm"
            >
              Add
            </button>
          </div>
        </fieldset>
        )}

        {habit && <BuddyPicker buddies={buddies} nudges={nudges} onChange={(b, n) => (setBuddyIds(b), setNudges(n))} />}

        <div className="flex flex-wrap items-center gap-2 text-sm">
          Group
          <select aria-label="Group" value={groupId ?? ""} onChange={(e) => setGroupId(e.target.value || null)} className={field}>
            <option value="">None</option>
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
          <input value={newGroup} onChange={(e) => setNewGroup(e.target.value)} placeholder="or new group…" aria-label="New group" className={`${field} w-36`} />
        </div>

        <div className="flex justify-end gap-2 border-t border-border pt-4">
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" type="submit" disabled={!name.trim()}>
            {habit ? "Save" : "Create habit"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
