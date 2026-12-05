import { useCallback, useEffect, useState } from "react";
import { useSync } from "../../lib/sync/engine";
import { checkServerVersion, useServerVersion } from "../../lib/sync/serverVersion";
import * as api from "../../lib/sync/social";
import { toast } from "../../stores/toast";
import { confirm } from "../../stores/ui";
import { openSettingsPage } from "../../stores/settings";
import { copyText } from "../friends/attempt";
import { ServerUpdateNotice } from "../friends/ServerUpdateNotice";
import { CalendarAccountsSection } from "./CalendarAccountsSection";
import { AccessPicker } from "./AccessPicker";
import { SubscriptionsPanel } from "./SubscriptionsPanel";

const fail = (e: unknown, fallback: string) => toast(e instanceof api.SocialError ? e.message : fallback);

function Webhook() {
  const [has, setHas] = useState<boolean | null>(null);
  const [secret, setSecret] = useState<string | null>(null);
  const [access, setAccess] = useState<api.Access | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    api.hasWebhook().then(setHas, () => setHas(null));
    api.webhookAccess().then(setAccess, () => setAccess(null));
  }, []);
  useEffect(load, [load]);
  const changeAccess = async (a: api.Access) => {
    if (busy) return;
    setBusy(true);
    try {
      await api.setWebhookScopes(a);
      setAccess(a);
    } catch (e) {
      fail(e, "Couldn't change the access.");
    } finally {
      setBusy(false);
    }
  };

  const create = async () => {
    if (busy) return;
    if (has && !(await confirm("Make a new webhook secret?", "The old secret stops working right away.", "Make new"))) return;
    setBusy(true);
    try {
      const s = await api.createWebhook();
      setSecret(s);
      setHas(true);
      toast((await copyText(s)) ? "Webhook secret copied. It's shown only once." : "Webhook made. Copy the secret now; it's shown only once.");
    } catch (e) {
      fail(e, "Couldn't make a webhook.");
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    if (busy) return;
    if (!(await confirm("Delete the webhook?", "Anything posting to it stops adding tasks.", "Delete"))) return;
    setBusy(true);
    try {
      await api.deleteWebhook();
      setHas(false);
      setSecret(null);
    } catch (e) {
      fail(e, "Couldn't delete it.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-medium">Webhook</span>
        <span className="flex items-center gap-2">
          {has && (
            <button type="button" disabled={busy} className="btn btn-ghost text-danger" onClick={() => void remove()}>
              Delete
            </button>
          )}
          {has === null ? (
            <button type="button" disabled={busy} className="btn btn-secondary" onClick={load}>
              Check webhook status
            </button>
          ) : (
            <button type="button" disabled={busy} className="btn btn-secondary" onClick={() => void create()}>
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

/** Settings → Agents, second half: the private webhook (D263, ADR 0008). */
export function ChatsSection() {
  const account = useSync((s) => s.account);
  const behind = useServerVersion((s) => s.state) === "behind";
  useEffect(() => {
    if (account) void checkServerVersion().catch(() => undefined);
  }, [account]);

  if (!account) return <NeedAccount what="The webhook" />;
  if (behind) return <ServerUpdateNotice />;
  return <Webhook />;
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
