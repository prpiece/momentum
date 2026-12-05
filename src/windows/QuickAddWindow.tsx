import { CalendarDays, List, Mic, Plus } from "lucide-react";
import { CHIP_ICON } from "../features/tasks/chipIcons";
import { useEffect, useMemo, useRef, useState } from "react";
import { formatTime, relativeDayLabel, toLocalDate, todayLocal } from "../domain/dates";
import { parseQuickAdd, planningChipLabel, withoutToken, withToken, type ChipKind } from "../domain/quickAdd";
import { contextLabel, type QuickAddContext } from "../domain/quickAddContext";
import { describeRule } from "../domain/recurrence";
import { deadlineHint } from "../domain/planText";
import { PRIORITY_LABEL } from "../domain/types";
import { apply, readAppearance } from "../lib/applySettings";
import { parseVoicePopupEvent, type CompleteCandidate } from "../domain/voice";
import { CompleteConfirm } from "./CompleteConfirm";
import { TokenPicker } from "./TokenPicker";
import { useTokenSuggest } from "../components/ui/TokenSuggest";

/** Voice quick-add as the popup sees it; the main window drives it with `quickadd:voice` (D81). */
type VoicePhase = { kind: "idle" } | { kind: "listening" } | { kind: "transcribing" } | { kind: "error"; message: string };

const PRIORITY_OPTIONS = [{ value: "high", label: "High" }, { value: "medium", label: "Medium" }, { value: "low", label: "Low" }];
const nameKey = (s: string) => s.replace(/\s+/g, "").toLowerCase();


/**
 * The small always-on-top window behind the global shortcut. It has no database access: it
 * parses for preview only and hands the text to the main window, which creates the task.
 */
export function QuickAddWindow() {
  const [text, setText] = useState("");
  const [raw, setRaw] = useState(false);
  /** D90: any voice text makes the entry spoken until the input is emptied or the popup closes. */
  const [spoken, setSpoken] = useState(false);
  const [context, setContext] = useState<QuickAddContext | null>(null);
  const [lists, setLists] = useState<string[]>([]);
  const [tags, setTags] = useState<string[]>([]);
  const [appearance, setAppearance] = useState(readAppearance);
  const [voice, setVoice] = useState<VoicePhase>({ kind: "idle" });
  /** A spoken "complete ..." waiting for a yes (D95); `text` is the transcript, restored if the user backs out. */
  const [confirm, setConfirm] = useState<{ text: string; candidates: CompleteCandidate[]; picked: number } | null>(null);
  const [level, setLevel] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const smart = appearance?.smartParse ?? true;
  const parsed = useMemo(() => parseQuickAdd(text, new Date(), smart && !raw, lists, spoken ? "spoken" : "typed"), [text, smart, raw, lists, spoken]);
  const parsing = smart && !raw;
  /** Tap-to-set (D89): edits the text, so the main window still parses one source of truth. */
  const chipsOf = (t: string) => parseQuickAdd(t, new Date(), true, lists, spoken ? "spoken" : "typed").chips;
  const setToken = (kind: "priority" | "list", token: string) => setText((t) => withToken(t, chipsOf(t), kind, token));
  /** D91: "None" in a filled chip's picker removes the token. */
  const clearToken = (kind: "priority" | "list") => setText((t) => withoutToken(t, chipsOf(t), kind));

  useEffect(() => {
    if (!text) setSpoken(false);
  }, [text]);

  // "Plan time for it" (v2, mock 04): a dated entry with an hour or more reads as a deadline; the switch adds `$assignment`.
  const studyChip = parsed.chips.find((c) => c.kind === "study");
  const hint = parsing && !confirm ? deadlineHint(parsed, todayLocal(), appearance?.timeFormat ?? "24h") : null;
  const togglePlan = () =>
    setText((t) => (studyChip ? `${t.slice(0, studyChip.start)}${t.slice(studyChip.end)}`.replace(/\s+/g, " ").trim() : `${t.trimEnd()} $assignment`));
  const busy = voice.kind === "listening" || voice.kind === "transcribing";
  const busyRef = useRef(busy);
  busyRef.current = busy;

  const hasHint = hint !== null;
  const confirmCount = confirm?.candidates.length ?? 0;
  useEffect(() => {
    void (async () => {
      const [{ getCurrentWindow }, { LogicalSize }] = await Promise.all([import("@tauri-apps/api/window"), import("@tauri-apps/api/dpi")]);
      const height = confirmCount > 0 ? Math.min(340, 140 + confirmCount * 44) : hasHint ? 230 : 160;
      await getCurrentWindow().setSize(new LogicalSize(620, height));
    })().catch(() => undefined);
  }, [hasHint, confirmCount]);

  useEffect(() => {
    if (appearance) apply(appearance);
    const onStorage = () => setAppearance(readAppearance());
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [appearance]);

  useEffect(() => {
    let off: (() => void)[] = [];
    let disposed = false;
    void (async () => {
      const { listen, emit } = await import("@tauri-apps/api/event");
      const { getCurrentWindow } = await import("@tauri-apps/api/window");
      const w = getCurrentWindow();
      off = [
        await listen<{ context: QuickAddContext | null; lists: unknown; tags: unknown }>("quickadd:focus", (e) => {
          setContext(e.payload.context);
          // Boundary: only strings become list and tag names.
          const strings = (v: unknown) => (Array.isArray(v) ? v.filter((n): n is string => typeof n === "string") : []);
          setLists(strings(e.payload.lists));
          setTags(strings(e.payload.tags));
          setAppearance(readAppearance());
          input.current?.focus();
          input.current?.select();
        }),
        await listen<unknown>("quickadd:voice", (e) => {
          const v = parseVoicePopupEvent(e.payload);
          if (!v) return;
          if (v.kind === "close") return void close();
          if (v.kind === "confirm") {
            setConfirm({ text: v.text, candidates: v.candidates, picked: 0 });
            setVoice({ kind: "idle" });
          } else if (v.kind === "text") {
            setText((t) => (t.trim() ? `${t.trimEnd()} ${v.text}` : v.text));
            setSpoken(true);
            setVoice({ kind: "idle" });
          } else setVoice(v);
          if (v.kind === "listening") setLevel(0);
          input.current?.focus();
        }),
        await listen<number>("voice:level", (e) => setLevel(e.payload)),
        await w.onFocusChanged(({ payload }) => {
          if (!payload && !busyRef.current) void hide();
        }),
      ];
      // Unmounted while registering (StrictMode's double mount): don't leave duplicate listeners.
      if (disposed) return off.forEach((f) => f());
      void emit("quickadd:ready");
    })();
    return () => {
      disposed = true;
      off.forEach((f) => f());
    };
  }, []);

  /** D91: closing any way drops the text, chips and spoken flag, so the next open starts empty. */
  const close = async () => {
    setText("");
    setRaw(false);
    setContext(null);
    setConfirm(null);
    setVoice({ kind: "idle" });
    const { getCurrentWindow } = await import("@tauri-apps/api/window");
    await getCurrentWindow().hide();
  };
  /** Closing also drops a recording in progress (the main window ignores it otherwise). */
  const hide = async () => {
    const { emit } = await import("@tauri-apps/api/event");
    await emit("voice:cancel");
    await close();
  };
  const toggleVoice = async () => {
    const { emit } = await import("@tauri-apps/api/event");
    await emit("voice:toggle");
  };
  const submit = async () => {
    if (!text.trim()) return;
    const { emit } = await import("@tauri-apps/api/event");
    await emit("quickadd:create", { text, raw, context, spoken });
    await hide();
  };
  /** The main window re-checks the id and completes the task (D33, D95). */
  const complete = async (id: string) => {
    const { emit } = await import("@tauri-apps/api/event");
    await emit("quickadd:complete", { id });
    await close();
  };
  /** Backing out of a confirmation keeps what was said as a new, spoken entry. */
  const backOut = () => {
    if (!confirm) return;
    setText(confirm.text);
    setSpoken(true);
    setConfirm(null);
  };

  const today = todayLocal();
  const ac = useTokenSuggest({ text, setText, input, lists: parsing ? lists : [], tags: parsing ? tags : [] });
  const label = (kind: ChipKind, chipText: string, value?: string) => {
    const s = parsed.schedule;
    if (kind === "date" && s.kind === "day") return relativeDayLabel(s.date, today);
    if (kind === "date" && s.kind === "timed") return `${relativeDayLabel(toLocalDate(new Date(s.start)), today)} ${formatTime(new Date(s.start), appearance?.timeFormat ?? "24h")}`;
    const planning = planningChipLabel(kind, parsed, today);
    if (planning) return planning;
    if (kind === "priority" && parsed.priority !== null) return PRIORITY_LABEL[parsed.priority];
    if (kind === "repeat" && parsed.rule) return describeRule(parsed.rule);
    if (kind === "list" && parsed.listName) return lists.find((n) => nameKey(n) === nameKey(parsed.listName ?? "")) ?? parsed.listName;
    return value ?? chipText;
  };
  const picker = (kind: "priority" | "list", filled: string | null) => (
    <TokenPicker
      key={kind}
      icon={CHIP_ICON[kind]}
      ariaLabel={kind === "priority" ? "Priority" : "List"}
      empty={kind === "priority" ? "+ Priority" : "+ List"}
      options={kind === "priority" ? PRIORITY_OPTIONS : lists.map((n) => ({ value: n, label: n }))}
      filled={filled}
      onPick={(v) => setToken(kind, kind === "priority" ? `!${v}` : `~${v.replace(/\s+/g, "")}`)}
      onClear={() => clearToken(kind)}
      onDone={() => input.current?.focus()}
    />
  );
  return (
    <div className="layer flex h-full flex-col overflow-hidden rounded-panel">
      <div className="flex h-16 shrink-0 items-center gap-3 pl-4 pr-2.5">
        {voice.kind === "listening" ? (
          <span className="grid size-5 place-items-center" aria-hidden>
            <span className="size-2.5 rounded-full bg-danger transition-transform duration-75" style={{ transform: `scale(${1 + level * 1.2})` }} />
          </span>
        ) : (
          <Plus size={20} strokeWidth={1.75} className="text-muted" />
        )}
        <input
          ref={input}
          autoFocus
          value={text}
          onChange={(e) => setText(e.target.value)}
          {...ac.inputProps}
          onKeyDown={(e) => {
            if (!confirm && ac.onKeyDown(e)) return;
            if (confirm) {
              const n = confirm.candidates.length;
              if (e.key === "Enter" && !e.nativeEvent.isComposing) void complete(confirm.candidates[confirm.picked].id);
              else if (e.key === "Escape") backOut();
              else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                setConfirm({ ...confirm, picked: (confirm.picked + (e.key === "ArrowDown" ? 1 : n - 1)) % n });
              }
              return;
            }
            if (e.key === "Enter" && !e.nativeEvent.isComposing && !busy) void submit();
            if (e.key === "Escape") {
              if (parsed.chips.length && !raw && !busy) setRaw(true);
              else void hide();
            }
          }}
          placeholder={voice.kind === "listening" ? "Listening… release the shortcut or click the mic when done" : voice.kind === "transcribing" ? "Transcribing…" : "Add a task to Momentum…"}
          readOnly={busy || confirm !== null}
          aria-label="Quick add task"
          className="h-full min-w-0 flex-1 bg-transparent text-[length:var(--fs-xl)] outline-none placeholder:text-muted focus-visible:outline-none"
        />
        <button
          type="button"
          onClick={() => void toggleVoice()}
          disabled={voice.kind === "transcribing"}
          aria-pressed={voice.kind === "listening"}
          aria-label={voice.kind === "listening" ? "Stop listening" : "Speak a task"}
          title={voice.kind === "listening" ? "Stop listening" : "Speak a task (or hold the push-to-talk shortcut)"}
          className={`btn icon-btn ${voice.kind === "listening" ? "btn-primary" : "btn-ghost text-muted"}`}
        >
          <Mic size={18} strokeWidth={1.75} className={voice.kind === "transcribing" ? "animate-pulse" : ""} />
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto pb-3 pl-[48px] pr-4">
      {confirm && <CompleteConfirm candidates={confirm.candidates} picked={confirm.picked} onPick={(picked) => setConfirm({ ...confirm, picked })} onConfirm={(id) => void complete(id)} onCancel={backOut} />}
      {!confirm && ac.open && <div className="min-h-7">{ac.row}</div>}
      <div className={`min-h-7 flex-wrap items-center gap-1.5 ${confirm || ac.open ? "hidden" : "flex"}`}>
        {voice.kind === "error" && (
          <span role="alert" className="text-xs font-medium text-danger">
            {voice.message}
          </span>
        )}
        {(context || parsed.chips.length > 0) && <span className="mr-0.5 text-[length:var(--fs-xs)] text-muted">Read as</span>}
        {context && (
          <span className="pchip">
            {context.kind === "list" ? <List size={14} strokeWidth={1.75} /> : <CalendarDays size={14} strokeWidth={1.75} />}
            {contextLabel(context, today)}
          </span>
        )}
        {parsed.chips.map((c) => {
          if (c.kind === "priority" || (c.kind === "list" && lists.length > 0)) return picker(c.kind, label(c.kind, c.text));
          const Icon = CHIP_ICON[c.kind];
          return (
            <span key={`${c.kind}-${c.start}`} className="pchip">
              <Icon size={14} strokeWidth={1.75} />
              {label(c.kind, c.text, c.value)}
            </span>
          );
        })}
        {parsing && (
          <>
            {!parsed.chips.some((c) => c.kind === "priority") && picker("priority", null)}
            {lists.length > 0 && !parsed.chips.some((c) => c.kind === "list") && picker("list", null)}
            <button
              type="button"
              onClick={() => {
                setText((t) => `${t.trimEnd()} #`.trimStart());
                input.current?.focus();
              }}
              className="pchip border-dashed text-fg-2 hover:bg-surface-2"
            >
              + Tag
            </button>
          </>
        )}
      </div>
      {hint && (
        <div className="mt-2.5 flex items-center gap-3 rounded-card bg-surface-2 px-3.5 py-2.5">
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="font-semibold">Plan time for it</span>
            <span className="truncate text-[length:var(--fs-xs)] text-fg-2">{hint}</span>
          </span>
          <button type="button" role="switch" aria-checked={!!studyChip} aria-label="Plan time for it" onClick={togglePlan} className={`relative h-5 w-[34px] shrink-0 rounded-full ${studyChip ? "bg-fg" : "bg-control-border"}`}>
            <span className={`absolute top-0.5 size-4 rounded-full bg-surface shadow-[0_1px_2px_rgba(14,15,21,0.2)] ${studyChip ? "left-4" : "left-0.5"}`} />
          </button>
        </div>
      )}
      </div>
      <div className="flex h-10 shrink-0 items-center gap-3 border-t border-border pl-4 pr-3 text-[length:var(--fs-xs)] text-muted">
        <span className="flex-1" />
        <span className="inline-flex items-center gap-1.5">
          <kbd className="kbd">Enter</kbd> add
        </span>
        <span className="inline-flex items-center gap-1.5">
          <kbd className="kbd">Esc</kbd> {parsed.chips.length && !raw ? "plain text" : "close"}
        </span>
        <button type="button" disabled={!text.trim() || busy || confirm !== null} onClick={() => void submit()} className="btn btn-primary btn-sm">
          {parsed.listName ? `Add to ${lists.find((n) => nameKey(n) === nameKey(parsed.listName ?? "")) ?? parsed.listName}` : "Add"}
        </button>
      </div>
    </div>
  );
}
