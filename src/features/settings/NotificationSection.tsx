import { trayName } from "../../lib/platform";
import { AlarmClock, BellRing, Check, Monitor, PanelBottom, PanelTop, X } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { Segmented } from "../../components/ui/Segmented";
import { Switch } from "../../components/ui/Switch";
import type { NotifySettings } from "../../domain/types";
import { testNotification } from "../../lib/os";
import type { Friend } from "../../lib/sync/social";
import { useData } from "../../stores/data";
import { useSettingsDraft } from "../../stores/settingsDraft";
import { useSocial } from "../../stores/social";

type Flag = { [K in keyof NotifySettings]: NotifySettings[K] extends boolean ? K : never }[keyof NotifySettings];

const KINDS: [Flag, string, string][] = [
  ["taskReminders", "Task reminders", "The reminders you set on a task"],
  ["starts", "When things start", "Timed tasks and events, at their start time"],
  ["habitReminders", "Habit reminders", "At each habit's reminder times, while it's still due"],
  ["digest", "Daily summary", "What's due today and overdue, once a day"],
  ["focus", "Focus timer", "When a focus session or break ends"],
  ["quickAdd", "Global quick add", "Confirms tasks added from anywhere"],
];

export function Line({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <div className="flex items-center gap-4">
      <div className="min-w-0 flex-1">
        <div className="font-medium">{title}</div>
        {hint && <div className="text-[length:var(--fs-sm)] text-muted">{hint}</div>}
      </div>
      {children}
    </div>
  );
}

/** A still of the popup card, so the style choice is visible before anything fires. */
function Preview({ style }: { style: NotifySettings["style"] }) {
  return (
    <div className="flex flex-wrap items-end gap-3 rounded-card bg-bg p-3" aria-hidden="true">
      {style !== "system" && (
        <div className="layer w-64 rounded-card p-3">
          <div className="flex items-start gap-2.5">
            <span className="grid size-7 shrink-0 place-items-center rounded-full bg-accent-soft text-accent">
              <AlarmClock size={15} />
            </span>
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold">Dentist appointment</div>
              <div className="text-xs text-muted">Today at 14:30</div>
            </div>
          </div>
          <div className="mt-2.5 flex gap-1.5">
            <span className="flex h-6 items-center gap-1 rounded-control bg-accent px-2 text-[length:var(--fs-xs)] font-medium text-accent-fg">
              <Check size={12} /> Done
            </span>
            <span className="flex h-6 items-center rounded-control bg-surface-2 px-2 text-[length:var(--fs-xs)] text-fg-2">10 min</span>
            <span className="flex h-6 items-center rounded-control bg-surface-2 px-2 text-[length:var(--fs-xs)] text-fg-2">1 hour</span>
          </div>
        </div>
      )}
      {style !== "popup" && (
        <div className="flex w-56 items-start gap-2 rounded-control border border-border bg-surface p-2.5">
          <Monitor size={14} className="mt-0.5 shrink-0 text-muted" />
          <div className="min-w-0">
            <div className="truncate text-xs font-semibold">Dentist appointment</div>
            <div className="text-[length:var(--fs-xs)] text-muted">System notification</div>
          </div>
        </div>
      )}
    </div>
  );
}

const toggleId = (ids: string[], id: string) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]);

function FriendPicker({ friends, selected, onToggle, hint }: { friends: Friend[]; selected: string[]; onToggle: (id: string) => void; hint?: string }) {
  if (friends.length === 0) return <p className="text-[length:var(--fs-xs)] text-muted">No accepted friends yet.</p>;
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap gap-1.5">
        {friends.map((f) => {
          const on = selected.includes(f.id);
          const label = f.displayName || `@${f.handle}`;
          return (
            <button
              key={f.id}
              type="button"
              aria-pressed={on}
              onClick={() => onToggle(f.id)}
              className={`flex h-7 items-center gap-1.5 rounded-control border px-2.5 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text ${
                on ? "border-accent bg-accent-soft text-fg" : "border-border text-fg-2 hover:bg-surface-2"
              }`}
            >
              {on && <Check size={12} />}
              <span className="max-w-[160px] truncate">{label}</span>
            </button>
          );
        })}
      </div>
      {hint && <p className="text-[length:var(--fs-xs)] text-muted">{hint}</p>}
    </div>
  );
}

export function NotificationSection() {
  const { draft, update } = useSettingsDraft();
  const friends = useSocial((s) => s.friends);
  const lists = useData((s) => s.lists);
  const acceptedFriends = useMemo(() => friends.filter((f) => f.status === "accepted"), [friends]);
  const n = draft.notify;
  const set = (patch: Partial<NotifySettings>) => update({ notify: { ...n, ...patch } });
  const [chatSpecific, setChatSpecific] = useState(n.chatAllowedFrom.length > 0);
  const showChatPicker = chatSpecific || n.chatAllowedFrom.length > 0;
  const sr = draft.streakReminder;
  const autoFocus = draft.autoFocus;

  return (
    <div className="space-y-4">
      <Line title="Notifications" hint={`Reminders keep firing while Momentum sits in the ${trayName}.`}>
        <Switch checked={n.enabled} onChange={(enabled) => set({ enabled })} label="Notifications" />
      </Line>
      <div className={`space-y-4 transition-opacity duration-[var(--dur)] ${n.enabled ? "" : "pointer-events-none opacity-45"}`} aria-disabled={!n.enabled} inert={!n.enabled}>
        <div className="space-y-3 border-t border-border pt-4">
          <div className="t-label text-muted">What notifies</div>
          {KINDS.map(([k, title, hint]) => (
            <Line key={k} title={title} hint={hint}>
              {k === "digest" && n.digest && (
                <input type="time" aria-label="Daily summary time" value={n.digestTime} onChange={(e) => e.target.value && set({ digestTime: e.target.value })} className="input w-auto tabular-nums" />
              )}
              <Switch checked={n[k]} onChange={(v) => set({ [k]: v })} label={title} />
            </Line>
          ))}
          <Line title="Streak at risk" hint="One reminder for habits whose streak is about to break">
            {sr.on && (
              <input type="time" aria-label="Streak reminder time" value={sr.time} onChange={(e) => e.target.value && update({ streakReminder: { ...sr, time: e.target.value } })} className="input w-auto tabular-nums" />
            )}
            <Switch checked={sr.on} onChange={(on) => update({ streakReminder: { ...sr, on } })} label="Streak at risk" />
          </Line>
        </div>
        <div className="space-y-3 border-t border-border pt-4">
          <div className="t-label text-muted">Friends &amp; shared lists</div>
          <Line title="Shared list chat" hint="Mentions (@handle or name) and comments in shared lists">
            <Segmented
              name="notify-chat"
              label="Shared list chat notifications"
              value={n.chatMessages}
              onChange={(chatMessages) => set({ chatMessages })}
              options={[
                { value: "off", label: "Off" },
                { value: "mentions", label: "Mentions" },
                { value: "all", label: "All messages" },
              ]}
            />
          </Line>
          {n.chatMessages !== "off" && (
            <div className="space-y-2 pl-3 border-l border-border">
              <Line title="Who can notify me" hint="Limit chat notifications to specific friends">
                <Segmented
                  name="notify-chat-from"
                  label="Who can notify me in chat"
                  value={showChatPicker ? "specific" : "everyone"}
                  onChange={(mode) => {
                    if (mode === "everyone") {
                      setChatSpecific(false);
                      set({ chatAllowedFrom: [] });
                    } else {
                      setChatSpecific(true);
                    }
                  }}
                  options={[
                    { value: "everyone", label: "Everyone" },
                    { value: "specific", label: "Specific friends" },
                  ]}
                />
              </Line>
              {showChatPicker && (
                <FriendPicker
                  friends={acceptedFriends}
                  selected={n.chatAllowedFrom}
                  onToggle={(id) => set({ chatAllowedFrom: toggleId(n.chatAllowedFrom, id) })}
                  hint={n.chatAllowedFrom.length === 0 ? "Select one or more friends — leaving none selected allows everyone." : undefined}
                />
              )}
            </div>
          )}
          {n.mutedLists.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[length:var(--fs-sm)] font-medium">Muted lists</div>
              <div className="flex flex-wrap gap-1.5">
                {n.mutedLists.map((id) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => set({ mutedLists: n.mutedLists.filter((x) => x !== id) })}
                    className="flex h-7 items-center gap-1.5 rounded-control border border-border bg-surface-2 px-2.5 text-xs text-fg-2 hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text"
                    title="Unmute list notifications"
                  >
                    <span className="max-w-[160px] truncate">{lists[id]?.name ?? "Shared list"}</span>
                    <X size={12} />
                  </button>
                ))}
              </div>
            </div>
          )}
          <Line title="Friend focus sessions" hint="Notify when a friend starts a focus session so you can join">
            <Segmented
              name="notify-friend-focus"
              label="Friend focus session notifications"
              value={n.friendFocus}
              onChange={(friendFocus) => set({ friendFocus })}
              options={[
                { value: "off", label: "Off" },
                { value: "selected", label: "Selected friends" },
                { value: "all", label: "All friends" },
              ]}
            />
          </Line>
          {n.friendFocus === "selected" && (
            <div className="pl-3 border-l border-border">
              <FriendPicker
                friends={acceptedFriends}
                selected={n.friendFocusIds}
                onToggle={(id) => set({ friendFocusIds: toggleId(n.friendFocusIds, id) })}
              />
            </div>
          )}
          <Line title="Only when away" hint="Only when Momentum isn't focused">
            <Switch checked={n.socialOnlyWhenAway} onChange={(socialOnlyWhenAway) => set({ socialOnlyWhenAway })} label="Only when away" />
          </Line>
        </div>
        <div className="space-y-3 border-t border-border pt-4">
          <div className="t-label text-muted">How they look</div>
          <Line title="Style" hint="The popup has Done, Snooze and Open buttons.">
            <Segmented
              name="notify-style"
              label="Notification style"
              value={n.style}
              onChange={(style) => set({ style })}
              options={[
                { value: "popup", label: "Popup" },
                { value: "system", label: "System" },
                { value: "both", label: "Both" },
              ]}
            />
          </Line>
          {n.style !== "system" && (
            <>
              <Line title="Popup position">
                <div className="flex gap-1">
                  {(
                    [
                      ["bottom-right", "Bottom right", PanelBottom],
                      ["top-right", "Top right", PanelTop],
                    ] as const
                  ).map(([v, label, Icon]) => (
                    <button key={v} type="button" aria-pressed={n.corner === v} onClick={() => set({ corner: v })} className={`flex h-8 items-center gap-1.5 rounded-control border px-2.5 text-xs ${n.corner === v ? "border-accent bg-accent-soft text-fg" : "border-border text-fg-2 hover:bg-surface-2"}`}>
                      <Icon size={14} /> {label}
                    </button>
                  ))}
                </div>
              </Line>
              <Line title="Chime" hint="A soft two-note sound with each popup.">
                <Switch checked={n.sound} onChange={(sound) => set({ sound })} label="Chime" />
              </Line>
            </>
          )}
          <Preview style={n.style} />
          <button type="button" onClick={testNotification} className="flex h-9 items-center gap-2 rounded-control border border-border px-3 text-sm hover:bg-surface-2">
            <BellRing size={15} /> Send a test notification
          </button>
        </div>
      </div>
      <div className="border-t border-border pt-4">
        <Line title="Start focus at time blocks" hint="A task on the calendar starts a focus session when its time begins, on this device">
          <Switch checked={autoFocus} onChange={(v) => update({ autoFocus: v })} label="Start focus at time blocks" />
        </Line>
      </div>
    </div>
  );
}
