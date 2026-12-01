import { useCallback, useEffect, useState } from "react";
import { useSync } from "../../lib/sync/engine";
import { checkServerVersion, useServerVersion } from "../../lib/sync/serverVersion";
import * as api from "../../lib/sync/social";
import { toast } from "../../stores/toast";
import { confirm } from "../../stores/ui";
import { openSettingsPage } from "../../stores/settings";
import { copyText } from "../friends/attempt";
import { ServerUpdateNotice } from "../friends/ServerUpdateNotice";
import { useNow } from "../focus/FocusView";
import { CalendarAccountsSection } from "./CalendarAccountsSection";
import { accessLabel } from "../../domain/agentPermissions";
import { AccessPicker } from "./AccessPicker";
import { ConnectionRow } from "./ConnectionRow";
import { SubscriptionsPanel } from "./SubscriptionsPanel";

const CODE_MS = 10 * 60_000;
const SOURCE: Record<api.Connection["source"], string> = { discord: "Discord", slack: "Slack", telegram: "Telegram" };

const fail = (e: unknown, fallback: string) => toast(e instanceof api.SocialError ? e.message : fallback);

function LinkChat({ onLinked }: { onLinked: () => void }) {
  const [code, setCode] = useState<{ value: string; until: number } | null>(null);
  const now = useNow(code !== null);
  const left = code ? Math.max(0, code.until - now) : 0;

  // A linked chat shows up shortly after the code is used; check every few seconds while it's valid.
  useEffect(() => {
    if (!code || left <= 0) return;
    const id = setInterval(onLinked, 5000);
    return () => clearInterval(id);
  }, [code, left <= 0, onLinked]);

  const make = async () => {
    try {
      setCode({ value: await api.createLinkCode(), until: Date.now() + CODE_MS });
    } catch (e) {
      fail(e, "Couldn't make a code.");
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-medium">Link a chat</span>
        <button type="button" className="btn btn-secondary" onClick={() => void make()}>
          {code && left > 0 ? "New code" : "Get a code"}
        </button>
      </div>
      {code && left > 0 ? (
        <div className="flex items-center gap-4">
          <span className="text-[length:var(--fs-xl)] font-semibold tabular-nums tracking-widest" aria-label={`Code ${code.value.split("").join(" ")}`}>
            {code.value}
          </span>
          <span className="text-[length:var(--fs-sm)] tabular-nums text-muted">
            expires in {Math.floor(left / 60_000)}:{String(Math.floor((left % 60_000) / 1000)).padStart(2, "0")}
          </span>
        </div>
      ) : (
        code && <p className="text-[length:var(--fs-sm)] text-muted">That code expired. Get a new one.</p>
      )}
      <ul className="space-y-1 text-[length:var(--fs-sm)] text-muted">
        <li>
          Discord: <code>/task link {code?.value ?? "12345678"}</code>
        </li>
        <li>
          Slack: <code>/momentum link {code?.value ?? "12345678"}</code>
        </li>
        <li>
          Telegram: send <code>link {code?.value ?? "12345678"}</code> to the bot
        </li>
      </ul>
    </div>
  );
}

function Chat({ c, onChange }: { c: api.Connection; onChange: () => void }) {
  const name = `${SOURCE[c.source]}${c.label ? ` · ${c.label}` : ""}`;
  const setDigest = async (time: string | null) => {
    try {
      await api.setDigest(c.id, time);
      onChange();
    } catch (e) {
      fail(e, "Couldn't change the Digest.");
    }
  };
  const setAccess = async (a: api.Access) => {
    try {
      await api.setConnectionScopes(c.id, a);
      onChange();
    } catch (e) {
      fail(e, "Couldn't change the access.");
    }
  };
  const remove = async () => {
    if (!(await confirm(`Remove ${name}?`, "The chat stops adding tasks and sending its Digest. Link it again any time.", "Remove"))) return;
    try {
      await api.removeConnection(c.id);
      onChange();
    } catch (e) {
      fail(e, "Couldn't remove it.");
    }
  };
  const reads = c.scopes.includes("read");
  return (
    <ConnectionRow
      name={name}
      detail={`Chat · ${accessLabel(c.scopes)}${c.digestTime ? ` · Digest at ${c.digestTime}` : ""}`}
      sourceId={c.id}
      onRevoke={() => void remove()}
      revokeLabel="Remove"
      extra={
        c.digestTime ? (
          <button type="button" className="btn btn-ghost" onClick={() => void setDigest(null)}>
            Digest off
          </button>
        ) : undefined
      }
    >
      <div className="space-y-3">
        <AccessPicker name={name} kind="chat" access={c} onChange={(a) => void setAccess(a)} />
        {reads ? (
          <label className="flex items-center gap-2 text-[length:var(--fs-sm)] text-muted">
            Digest
            <input type="time" aria-label={`Digest time for ${SOURCE[c.source]}`} key={c.digestTime ?? ""} defaultValue={c.digestTime ?? ""} onBlur={(e) => e.target.value && e.target.value !== c.digestTime && void setDigest(e.target.value)} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} className="input w-auto tabular-nums" />
          </label>
        ) : (
          <p className="text-[length:var(--fs-xs)] text-muted">The Digest needs Read only or more.</p>
        )}
      </div>
    </ConnectionRow>
  );
}

function Webhook() {
  const [has, setHas] = useState<boolean | null>(null);
  const [secret, setSecret] = useState<string | null>(null);
  const [access, setAccess] = useState<api.Access | null>(null);

  const load = useCallback(() => {
    api.hasWebhook().then(setHas, () => setHas(null));
    api.webhookAccess().then(setAccess, () => setAccess(null));
  }, []);
  useEffect(load, [load]);
  const changeAccess = async (a: api.Access) => {
    try {
      await api.setWebhookScopes(a);
      setAccess(a);
    } catch (e) {
      fail(e, "Couldn't change the access.");
    }
  };

  const create = async () => {
    if (has && !(await confirm("Make a new webhook secret?", "The old secret stops working right away.", "Make new"))) return;
    try {
      const s = await api.createWebhook();
      setSecret(s);
      setHas(true);
      toast((await copyText(s)) ? "Webhook secret copied. It's shown only once." : "Webhook made. Copy the secret now; it's shown only once.");
    } catch (e) {
      fail(e, "Couldn't make a webhook.");
    }
  };
  const remove = async () => {
    if (!(await confirm("Delete the webhook?", "Anything posting to it stops adding tasks.", "Delete"))) return;
    try {
      await api.deleteWebhook();
      setHas(false);
      setSecret(null);
    } catch (e) {
      fail(e, "Couldn't delete it.");
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-medium">Webhook</span>
        <span className="flex items-center gap-2">
          {has && (
            <button type="button" className="btn btn-ghost text-danger" onClick={() => void remove()}>
              Delete
            </button>
          )}
          {has === null ? (
            <button type="button" className="btn btn-secondary" onClick={load}>
              Check webhook status
            </button>
          ) : (
            <button type="button" className="btn btn-secondary" onClick={() => void create()}>
              {has ? "Make a new secret" : "Create webhook"}
            </button>
          )}
        </span>
      </div>
      {has && access && <AccessPicker name="the webhook" kind="webhook" access={access} onChange={(a) => void changeAccess(a)} />}
      {secret && (
        <div className="flex items-center gap-2">
          <input readOnly aria-label="Webhook secret" value={secret} onFocus={(e) => e.currentTarget.select()} className="input min-w-0 flex-1 tabular-nums" />
          <button type="button" className="btn btn-secondary" onClick={() => void copyText(secret).then((ok) => toast(ok ? "Copied." : "Select the secret and copy it."))}>
            Copy
          </button>
        </div>
      )}
      <p className="text-[length:var(--fs-sm)] text-muted">
        Anything that can post to a URL can add a task to your Inbox. Send the secret in the <code>X-Webhook-Secret</code> header and keep it private.
      </p>
      <pre className="overflow-x-auto rounded-control bg-surface-2 px-3 py-2 text-[length:var(--fs-xs)]">{`curl -X POST ${api.webhookEndpoint()} -H "X-Webhook-Secret: ${secret ?? "<your secret>"}" -H "Content-Type: application/json" -d '{"text":"Buy milk tomorrow"}'`}</pre>
    </div>
  );
}

const NeedAccount = ({ what }: { what: string }) => (
  <div className="space-y-3">
    <p className="text-fg-2">{what} needs an account. Sign in to use it; everything else works without one.</p>
    <button type="button" className="btn btn-secondary" onClick={() => openSettingsPage("settings-account")}>
      Go to Account
    </button>
  </div>
);

/** Settings → Agents, second half: chats that add tasks and send a Digest, and a private webhook (D263, ADR 0008). */
export function ChatsSection() {
  const account = useSync((s) => s.account);
  const behind = useServerVersion((s) => s.state) === "behind";
  const [chats, setChats] = useState<api.Connection[]>([]);
  const load = useCallback(() => {
    if (account && !behind) api.myConnections().then(setChats, () => undefined);
  }, [account, behind]);
  useEffect(() => {
    if (account) void checkServerVersion().catch(() => undefined);
  }, [account]);
  useEffect(load, [load]);

  if (!account) return <NeedAccount what="Linking Discord, Slack or Telegram, and the webhook" />;
  if (behind) return <ServerUpdateNotice />;
  return (
    <>
      <LinkChat onLinked={load} />
      <div>
        <span className="font-medium">Linked chats</span>
        {chats.length ? (
          <ul className="mt-1 divide-y divide-border">
            {chats.map((c) => (
              <Chat key={c.id} c={c} onChange={load} />
            ))}
          </ul>
        ) : (
          <p className="mt-1 text-[length:var(--fs-sm)] text-muted">No chats linked yet.</p>
        )}
      </div>
      <Webhook />
    </>
  );
}

/** Settings → Calendars: Google Calendar and Outlook (FEAT-01, D345) and calendar links (.ics subscriptions). */
export function CalendarsSection() {
  const account = useSync((s) => s.account);
  const behind = useServerVersion((s) => s.state) === "behind";
  return (
    <>
      {!account ? <NeedAccount what="Connecting Google Calendar or Outlook" /> : behind ? <ServerUpdateNotice /> : <CalendarAccountsSection />}
      <div className="space-y-2">
        <span className="font-medium">Calendar links</span>
        <SubscriptionsPanel />
      </div>
    </>
  );
}
