import { format } from "date-fns";
import { MessageSquare, SendHorizontal, SquareSlash, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CHAT_COMMANDS, parseChatCommand } from "../../domain/chatCommand";
import { formatTime } from "../../domain/dates";
import { useData } from "../../stores/data";
import { useSettings } from "../../stores/settings";
import { PeerAvatar } from "./ListPresence";
import { sendChat, setChatOn, setChatOpen, useChat } from "./chat";

/** The toolbar's Chat button: on a shared list whose owner turned chat on (D403). */
export function ChatButton({ listId }: { listId: string }) {
  const on = useChat((s) => s.listId === listId && !!s.chat?.on);
  const open = useChat((s) => s.open);
  if (!on) return null;
  return (
    <button type="button" aria-pressed={open} onClick={() => setChatOpen(!open)} className={`btn btn-ghost ${open ? "is-on" : ""}`}>
      <MessageSquare size={16} strokeWidth={1.75} /> <span className="@max-[44rem]/tb:sr-only">Chat</span>
    </button>
  );
}

/** List settings: the owner turns chat on or off for a shared list. Applies at once. */
export function ChatToggle({ listId }: { listId: string }) {
  const chat = useChat((s) => (s.listId === listId ? s.chat : null));
  if (!chat?.owner) return null;
  return (
    <label className="flex items-start gap-2 text-sm">
      <input type="checkbox" checked={chat.on} onChange={(e) => void setChatOn(listId, e.target.checked)} className="mt-0.5 size-4 accent-[var(--accent)]" />
      <span>
        Chat for members
        <span className="block text-[length:var(--fs-sm)] text-fg-2">Everyone on the share can talk here, and editors can use commands like /add and /done.</span>
      </span>
    </label>
  );
}

function Help() {
  return (
    <ul className="flex flex-col gap-1.5 rounded-control bg-surface-2 px-3 py-2.5 text-[length:var(--fs-sm)]">
      {CHAT_COMMANDS.map((c) => (
        <li key={c.usage}>
          <span className="font-medium">{c.usage}</span> <span className="text-fg-2">{c.desc}</span>
        </li>
      ))}
    </ul>
  );
}

/** The chat beside a shared list, floating over its right side like the task drawer. */
export function ChatPanel({ listId }: { listId: string }) {
  const chat = useChat((s) => (s.listId === listId ? s.chat : null));
  const open = useChat((s) => s.open);
  const listName = useData((s) => s.lists[listId]?.name ?? "");
  const fmt = useSettings((s) => s.settings.timeFormat);
  const [text, setText] = useState("");
  const [help, setHelp] = useState(false);
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const count = chat?.messages.length ?? 0;
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" }); // newer WebView2 returns a Promise here: never hand it to React as a cleanup
  }, [count, open]);
  const host = document.querySelector("main");
  if (!open || !chat?.on || !host) return null;

  const submit = async () => {
    const line = text.trim();
    if (!line || busy) return;
    if (parseChatCommand(line).kind === "help") return setHelp(true), setText("");
    setBusy(true);
    if (await sendChat(listId, line)) setText("");
    setBusy(false);
  };

  return createPortal(
    <aside
      aria-label={`Chat for ${listName}`}
      className="layer layer-raised vt-drawer-right absolute bottom-2 right-2 top-2 z-30 flex w-[clamp(320px,30vw,400px)] max-w-[calc(100%-1rem)] flex-col overflow-hidden rounded-panel shadow-float max-[719px]:inset-0 max-[719px]:w-full max-[719px]:max-w-full max-[719px]:rounded-none"
      onKeyDown={(e) => e.key === "Escape" && setChatOpen(false)}
    >
      <header className="flex items-center gap-2 border-b border-border px-4 py-3">
        <h2 className="t-heading min-w-0 flex-1 truncate">Chat</h2>
        <button type="button" aria-label="Command help" aria-pressed={help} onClick={() => setHelp(!help)} className={`btn btn-ghost icon-btn size-8 text-muted ${help ? "is-on" : ""}`}>
          <SquareSlash size={16} strokeWidth={1.75} />
        </button>
        <button type="button" aria-label="Close chat" onClick={() => setChatOpen(false)} className="btn btn-ghost icon-btn size-8 text-muted">
          <X size={16} />
        </button>
      </header>
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 py-3" aria-live="polite">
        {count === 0 && <p className="text-[length:var(--fs-sm)] text-fg-2">No messages yet. Say hi, or type / for commands that change this list.</p>}
        {chat.messages.map((m) => {
          const name = m.mine ? "You" : m.displayName?.split(" ")[0] || `@${m.handle}`;
          const time = formatTime(new Date(m.createdAt), fmt);
          const day = format(new Date(m.createdAt), "d MMM");
          return m.kind === "command" ? (
            <p key={m.messageId} className="flex items-start gap-2 text-[length:var(--fs-sm)] text-fg-2">
              <SquareSlash size={14} strokeWidth={1.75} className="mt-0.5 shrink-0" />
              <span className="min-w-0 flex-1 break-words">
                <span className="font-medium text-fg">{name}</span> {m.body}
              </span>
              <span className="t-count shrink-0 text-[length:var(--fs-xs)] text-muted" title={day}>{time}</span>
            </p>
          ) : (
            <div key={m.messageId} className="flex items-start gap-2.5">
              <PeerAvatar person={m} size={24} />
              <div className="flex min-w-0 flex-1 flex-col">
                <span className="flex items-baseline gap-2">
                  <span className="truncate text-[length:var(--fs-sm)] font-semibold">{name}</span>
                  <span className="t-count text-[length:var(--fs-xs)] text-muted" title={day}>{time}</span>
                </span>
                <span className="whitespace-pre-wrap break-words">{m.body}</span>
              </div>
            </div>
          );
        })}
        {help && <Help />}
        <div ref={end} />
      </div>
      <form
        className="flex items-end gap-2 border-t border-border p-3"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <textarea
          rows={1}
          value={text}
          maxLength={2000}
          aria-label="Message"
          placeholder="Message, or / for commands"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void submit();
            }
          }}
          className="input min-h-[var(--control)] flex-1 resize-none py-1.5 leading-5"
        />
        <button type="submit" aria-label="Send" disabled={!text.trim() || busy} className="btn btn-secondary icon-btn size-[var(--control)]">
          <SendHorizontal size={16} strokeWidth={1.75} />
        </button>
      </form>
    </aside>,
    host,
  );
}
