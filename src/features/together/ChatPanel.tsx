import { format } from "date-fns";
import { MessageSquare, SendHorizontal, SquareSlash, X } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Switch } from "../../components/ui/Switch";
import { CHAT_COMMANDS, parseChatCommand } from "../../domain/chatCommand";
import { formatTime } from "../../domain/dates";
import { useSync } from "../../lib/sync/engine";
import * as api from "../../lib/sync/social";
import { useData } from "../../stores/data";
import { useSettings } from "../../stores/settings";
import { PeerAvatar } from "./ListPresence";
import { sendChat, setChatOn, setChatOpen, useChat } from "./chat";

/** List settings: the owner turns chat on or off for a shared list. Works even when the list isn't the open view. */
export function ChatToggle({ listId }: { listId: string }) {
  const storeChat = useChat((s) => (s.listId === listId ? s.chat : null));
  const account = useSync((s) => s.account);
  const [fetched, setFetched] = useState<api.ListChat | null>(null);

  useEffect(() => {
    if (storeChat || !account) return;
    let alive = true;
    void api.listChat(listId).then((res) => alive && setFetched(res), () => alive && setFetched(null));
    return () => {
      alive = false;
    };
  }, [listId, storeChat, account]);

  const chat = storeChat ?? fetched;
  if (!chat?.owner) return null;

  return (
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0">
        <div className="text-sm font-medium text-fg">Chat for members</div>
        <p className="text-[length:var(--fs-sm)] text-fg-2">Everyone on the share can talk here, and editors can use commands like /add and /done.</p>
      </div>
      <Switch
        checked={chat.on}
        label="Chat for members"
        onChange={async (v) => {
          const ok = await setChatOn(listId, v);
          if (ok && !storeChat) setFetched((prev) => (prev ? { ...prev, on: v } : prev));
        }}
      />
    </div>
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

/** Highlights `@mentions` in message text without matching email addresses. */
function renderMessageBody(body: string): ReactNode {
  const re = /(^|[^\w])(@[a-zA-Z0-9_-]+)/g;
  const parts: ReactNode[] = [];
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(body)) !== null) {
    const lead = m[1];
    const mention = m[2];
    const start = m.index + lead.length;
    if (start > last) parts.push(body.slice(last, start));
    parts.push(
      <span key={start} className="font-medium text-accent-text">
        {mention}
      </span>,
    );
    last = start + mention.length;
  }
  if (last === 0) return body;
  if (last < body.length) parts.push(body.slice(last));
  return parts;
}

/** Floating bottom-right chat launcher and compact animated popup for a shared list (D403). */
export function ChatPanel({ listId }: { listId: string }) {
  const chat = useChat((s) => (s.listId === listId ? s.chat : null));
  const open = useChat((s) => s.open);
  const unread = useChat((s) => s.unread[listId]);
  const listName = useData((s) => s.lists[listId]?.name ?? "");
  const fmt = useSettings((s) => s.settings.timeFormat);
  const [text, setText] = useState("");
  const [help, setHelp] = useState(false);
  const [busy, setBusy] = useState(false);
  const [mounted, setMounted] = useState(open);
  const [visible, setVisible] = useState(open);
  const end = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const launcherRef = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(open);
  const count = chat?.messages.length ?? 0;

  useEffect(() => {
    if (open) {
      wasOpen.current = true;
      setMounted(true);
      let raf2 = 0;
      const raf1 = requestAnimationFrame(() => {
        raf2 = requestAnimationFrame(() => setVisible(true));
      });
      return () => {
        cancelAnimationFrame(raf1);
        cancelAnimationFrame(raf2);
      };
    }
    if (wasOpen.current) {
      wasOpen.current = false;
      launcherRef.current?.focus();
    }
    setVisible(false);
    const t = setTimeout(() => setMounted(false), 190);
    return () => clearTimeout(t);
  }, [open]);

  useEffect(() => {
    if (mounted && open) {
      end.current?.scrollIntoView({ block: "end" });
      inputRef.current?.focus();
    }
  }, [count, open, mounted]);

  const host = document.querySelector("main");
  if (!chat?.on || !host) return null;

  const submit = async () => {
    const line = text.trim();
    if (!line || busy) return;
    if (parseChatCommand(line).kind === "help") return setHelp(true), setText("");
    setBusy(true);
    try {
      if (await sendChat(listId, line)) setText("");
    } finally {
      setBusy(false);
    }
  };

  const unreadCount = unread?.count ?? 0;
  const unreadMentions = unread?.mentions ?? 0;
  const badgeText = unreadMentions > 0 ? (unreadCount > 1 ? `@${unreadCount}` : "@") : unreadCount > 99 ? "99+" : String(unreadCount);

  return createPortal(
    <>
      <button
        ref={launcherRef}
        type="button"
        aria-label={unreadCount > 0 ? `Open chat for ${listName} (${unreadCount} unread)` : `Open chat for ${listName}`}
        aria-expanded={open}
        onClick={() => setChatOpen(true)}
        className={`layer layer-raised absolute bottom-4 right-4 z-30 flex h-10 items-center gap-2 rounded-full border border-border px-3.5 text-[length:var(--fs-sm)] font-medium text-fg shadow-float hover:bg-surface-2 max-[719px]:bottom-16 origin-bottom-right transition-[opacity,transform] duration-[var(--dur)] ease-[var(--ease-out)] ${
          open ? "pointer-events-none scale-95 opacity-0" : "scale-100 opacity-100"
        }`}
      >
        <MessageSquare size={16} strokeWidth={1.75} className="text-fg-2" />
        <span>Chat</span>
        {unreadCount > 0 && <span className="badge bg-accent text-accent-fg">{badgeText}</span>}
      </button>

      {mounted && (
        <aside
          aria-label={`Chat for ${listName}`}
          className={`layer layer-raised absolute bottom-4 right-4 z-30 flex h-[min(480px,calc(100%-5rem))] w-[min(360px,calc(100%-2rem))] flex-col overflow-hidden rounded-panel border border-border shadow-float max-[719px]:bottom-16 origin-bottom-right transition-[opacity,transform] duration-[var(--dur)] ${
            visible
              ? "translate-y-0 scale-100 opacity-100 ease-[var(--ease-out)]"
              : "pointer-events-none translate-y-2 scale-95 opacity-0 ease-[var(--ease-in)]"
          }`}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              setChatOpen(false);
            }
          }}
        >
          <header className="flex items-center gap-2 border-b border-border px-4 py-3">
            <MessageSquare size={15} strokeWidth={1.75} className="shrink-0 text-fg-2" />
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
              const created = Number.isFinite(Date.parse(m.createdAt)) ? new Date(m.createdAt) : null;
              const time = created ? formatTime(created, fmt) : "";
              const day = created ? format(created, "d MMM") : "";
              return m.kind === "command" ? (
                <p key={m.messageId} className="flex items-start gap-2 text-[length:var(--fs-sm)] text-fg-2">
                  <SquareSlash size={14} strokeWidth={1.75} className="mt-0.5 shrink-0" />
                  <span className="min-w-0 flex-1 break-words">
                    <span className="font-medium text-fg">{name}</span> {renderMessageBody(m.body)}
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
                    <span className="whitespace-pre-wrap break-words text-[length:var(--fs-base)]">{renderMessageBody(m.body)}</span>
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
              ref={inputRef}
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
        </aside>
      )}
    </>,
    host,
  );
}
