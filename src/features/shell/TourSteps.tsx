import { Lightbulb } from "lucide-react";
import type { ReactNode } from "react";
import { Keys } from "../../components/ui/Keys";
import { FEATURES } from "../../domain/features";
import type { ViewId } from "../../domain/types";

const Kbd = ({ children }: { children: string }) => <Keys keys={children} />;
const Token = ({ children }: { children: ReactNode }) => <code className="token">{children}</code>;
const Tip = ({ children }: { children: ReactNode }) => (
  <p className="flex gap-2 rounded-control bg-surface-2 px-2.5 py-2 text-[length:var(--fs-sm)] text-fg-2">
    <Lightbulb size={16} strokeWidth={1.75} className="shrink-0 text-accent-text" aria-hidden />
    <span>{children}</span>
  </p>
);

export type Step = {
  title: string;
  body: ReactNode;
  /** `[data-tour=…]` to spotlight, or "main" for the whole content area. None: a centered card. */
  target?: string;
  /** Opened before the step shows. */
  view?: ViewId;
  /** Clicks reach the spotlighted part, so you can try it. */
  interactive?: boolean;
};

/** A feature's one-line how-to from the registry, so the tour and Help say the same thing. */
const how = (id: string) => FEATURES.find((f) => f.id === id)?.howTo ?? "";

/** What a token does, for the quick-add step. */
const Tokens = ({ rows }: { rows: [token: string, what: string][] }) => (
  <dl className="grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-1.5 text-[length:var(--fs-sm)]">
    {rows.map(([t, what]) => (
      <div key={t} className="contents">
        <dt>
          <Token>{t}</Token>
        </dt>
        <dd>{what}</dd>
      </div>
    ))}
  </dl>
);

/**
 * The tour (D69, D178, D269): ten short steps. Each says what the part does and why it helps; shortcuts
 * come last, as a hint, because not everyone uses them. The how-to lines come from the feature registry.
 */
export const STEPS: Step[] = [
  {
    title: "Welcome to Momentum",
    target: "main",
    view: "home",
    body: (
      <>
        <p>This is Home. {how("home")}</p>
        <p>Start here each day for a quick look at what matters, then jump to any section from the tiles, or from the navigation on the side.</p>
        <Tip>
          <Kbd>G O</Kbd> comes back to Home from anywhere.
        </Tip>
      </>
    ),
  },
  {
    title: "Capture anything instantly",
    target: "quickadd",
    view: "today",
    interactive: true,
    body: (
      <>
        <p>Type what is on your mind and press Enter. Add details in plain words and Momentum picks them out, so you never have to click through forms. Try one now.</p>
        <Tokens
          rows={[
            ["tomorrow 5pm", "sets the date and time"],
            ["every mon", "repeats it"],
            ["!high", "sets the priority"],
            ["#school", "adds a tag"],
            ["~Work", "files it in a list"],
          ]}
        />
        <Tip>
          Press <Kbd>N</Kbd> in the app, or <Kbd>Ctrl Shift A</Kbd> from any other app (change it in Settings).
        </Tip>
      </>
    ),
  },
  {
    title: "Lists and folders",
    target: "lists",
    view: "today",
    body: (
      <>
        <p>
          {how("lists")} Drag a list to reorder it or drop it on a folder to file it. Right-click for Move up and Move down, rename, colour or archive.
        </p>
        <p>Keeping work, school and home apart means each list stays short and easy to scan.</p>
        <Tip>Use the + beside Lists to add one, and the folder button to group them.</Tip>
      </>
    ),
  },
  {
    title: "Today and Upcoming",
    target: "nav",
    view: "today",
    body: (
      <>
        <p>{how("smart-views")}</p>
        <p>You decide the day once, then open Today and just work down it. Anything you did not finish stays there, marked overdue, until you handle it.</p>
        <Tip>
          <Kbd>G I</Kbd>, <Kbd>G T</Kbd> and <Kbd>G U</Kbd> jump to Inbox, Today and Upcoming.
        </Tip>
      </>
    ),
  },
  {
    title: "Plan your time on the calendar",
    target: "main",
    view: "calendar",
    body: (
      <>
        <p>{how("calendar")} Dropping a task on a time slot blocks out time for it.</p>
        <p>Seeing tasks next to events shows how much really fits in a day, so your plan stays realistic.</p>
        <Tip>
          <Kbd>G C</Kbd> opens the calendar; <Kbd>D</Kbd>, <Kbd>W</Kbd> and <Kbd>M</Kbd> switch between day, week and month.
        </Tip>
      </>
    ),
  },
  {
    title: "Build habits",
    target: "main",
    view: "habits",
    body: (
      <>
        <p>{how("habits")}</p>
        <p>Small things done every day add up. Streaks make the chain visible, so it is easy to see what you want to keep going.</p>
        <Tip>
          <Kbd>G H</Kbd> opens Habits. Today lists the habits due, so you can check them off there too.
        </Tip>
      </>
    ),
  },
  {
    title: "Focus with a timer",
    target: "main",
    view: "focus",
    body: (
      <>
        <p>{how("focus")}</p>
        <p>Short, timed stretches with breaks in between keep your attention on one thing, and every session is logged in Progress.</p>
        <Tip>
          <Kbd>Ctrl Alt M</Kbd> keeps the timer and your next tasks on top while you work in other apps. You can change the key in Settings.
        </Tip>
      </>
    ),
  },
  {
    title: "Urgent or important?",
    target: "toolbar",
    view: "today",
    body: (
      <>
        <p>{how("matrix-mode")}</p>
        <p>When everything feels like a priority, the four quadrants show what to do now, what to schedule, what to hand off and what to drop. Board and Timeline are in the same menu.</p>
        <Tip>
          <Kbd>G M</Kbd> turns the view you are in into the matrix.
        </Tip>
      </>
    ),
  },
  {
    title: "Share and plan with friends",
    target: "main",
    view: "friends",
    body: (
      <>
        <p>{how("sharing")}</p>
        <p>Shared lists work well for a group project or a household. Friends see nothing of yours unless you share it, and you can also send a single task. Friends needs a free account, which also syncs your devices.</p>
      </>
    ),
  },
  {
    title: "Find anything, do anything",
    target: "search",
    view: "home",
    body: (
      <>
        <p>{how("palette")} You can also type a command such as “Dark theme” or “New list”.</p>
        <p>Settings → Help lists every feature, with its shortcut where it has one, and you can retake this tour from there.</p>
        <Tip>
          <Kbd>Ctrl K</Kbd> opens search from anywhere. <Kbd>?</Kbd> lists all shortcuts.
        </Tip>
      </>
    ),
  },
];
