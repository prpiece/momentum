import { useEffect, useState } from "react";
import { deleteAccount, keepAccount, loadAccount, saveHandle, sendCode, statusText, verifyCode, type Device, type OtherAccountChoice, type Profile } from "../../lib/sync/account";
import { clearSyncIssues, signOut, syncNow, useSync } from "../../lib/sync/engine";
import { setFocus } from "../../lib/sync/social";
import { syncConfigured } from "../../lib/sync/supabase";
import { Spinner } from "../../components/ui/Spinner";
import { progressText } from "../../domain/sync";
import { useOnline } from "../../lib/useOnline";
import { useResendWait } from "../../lib/useResendWait";
import { SiteLink } from "./SiteLink";
import { AvatarPicker } from "./AvatarPicker";
import { toast, useUi } from "../../stores/ui";

const btn = "btn btn-secondary";

/** 3-way choice when signing into a different account on a device with existing data: Cancel/Escape never wipes. */
const askOtherAccount = (): Promise<OtherAccountChoice> =>
  new Promise((resolve) => {
    const end = (c: OtherAccountChoice) => (useUi.setState({ confirmAsk: null }), resolve(c));
    useUi.getState().confirmAsk?.resolve(false);
    useUi.setState({
      confirmAsk: {
        title: "Add this device's data to your account?",
        body: "The data here belongs to another account. Add it to the account you're signing in to, or remove it from this device (a backup is kept).",
        confirm: "Add it",
        resolve: (ok) => end(ok ? "merge" : "cancel"),
        alt: { label: "Remove local data", run: () => end("wipe") },
      },
    });
  });

/** Settings → Account (v1.1): email-code sign-in, handle, sync status, devices, sign-out. */
export function AccountSection() {
  const account = useSync((s) => s.account);
  return (
    <div className="space-y-6">
      <AvatarPicker name={account ? "Me" : "Momentum"} />
      {!syncConfigured ? <p className="text-muted">Accounts and sync work in the desktop app.</p> : account ? <SignedIn account={account} /> : <SignIn />}
    </div>
  );
}

function SignIn() {
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sentAt, setSentAt] = useState<number | null>(null);
  const [problem, setProblem] = useState<{ message: string; expired: boolean } | null>(null);
  const wait = useResendWait(sentAt);
  const online = useOnline();

  const send = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const error = await sendCode(email);
      if (error) return toast(error);
      setSentAt(Date.now());
      setProblem(null);
      setCode("");
      setSent(true);
    } finally {
      setBusy(false);
    }
  };

  const verify = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const { ok, message, reason, synced } = await verifyCode(email, code, askOtherAccount);
      toast(message);
      setProblem(ok ? null : { message, expired: reason === "expired" });
      void synced?.then(toast, (err) => toast(`Sync failed: ${err instanceof Error ? err.message : String(err)}`));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3">
      <p className="text-fg-2">Sign in to keep your tasks, habits and settings in step on every device. Without an account, Momentum keeps working exactly as before.</p>
      {!online && <p className="text-[length:var(--fs-sm)] text-fg-2">You're offline. Signing in needs a connection; Momentum keeps working on this device.</p>}
      {!sent ? (
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!busy && agreed && email.includes("@")) void send();
          }}
        >
          <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" aria-label="Email" className="input w-full max-w-sm" autoComplete="email" />
          <label className="flex items-start gap-2 text-[length:var(--fs-sm)] text-fg-2">
            <input type="checkbox" className="mt-0.5 size-4 accent-[var(--accent)]" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
            <span>
              I'm 13 or older and I accept the <SiteLink page="terms.html">Terms</SiteLink> and the <SiteLink page="privacy.html">Privacy policy</SiteLink>.
            </span>
          </label>
          <button type="submit" disabled={busy || !agreed || !email.includes("@")} className="btn btn-primary">
            {busy ? <Spinner /> : null}
            {busy ? "Sending…" : "Email me a code"}
          </button>
        </form>
      ) : (
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!busy && /^\d{6}$/.test(code.trim())) void verify();
          }}
        >
          <p className="text-[length:var(--fs-sm)] text-fg-2">We sent a 6-digit code to {email.trim()}. The code lasts 10 minutes.</p>
          <input inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} placeholder="123456" aria-label="Code" className="input w-40 tabular-nums" />
          {problem && (
            <p className="text-[length:var(--fs-sm)] text-danger" role="alert">
              {problem.message}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={busy || !/^\d{6}$/.test(code.trim())} className="btn btn-primary">
              {busy ? <Spinner /> : null}
              {busy ? "Signing in…" : "Sign in"}
            </button>
            <button type="button" disabled={busy || wait > 0} onClick={() => void send()} className={problem?.expired ? "btn btn-primary" : btn}>
              <span className="tabular-nums">{wait > 0 ? `Send a new code in ${wait} s` : "Send a new code"}</span>
            </button>
            <button type="button" disabled={busy} onClick={() => setSent(false)} className={btn}>
              Use another email
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

function SignedIn({ account }: { account: string }) {
  const status = useSync((s) => s.status);
  const issues = useSync((s) => s.issues);
  const health = useSync((s) => s.health);
  const progress = useSync((s) => s.progress);
  const [email, setEmail] = useState<string | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [devices, setDevices] = useState<Device[]>([]);
  const [me, setMe] = useState<string | null>(null);
  const [leaving, setLeaving] = useState<null | "here" | "everywhere" | "delete">(null);
  const [deletesAt, setDeletesAt] = useState<Date | null>(null);
  const [handle, setHandle] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setEmail(null);
    setProfile(null);
    setDevices([]);
    setMe(null);
    setDeletesAt(null);
    setLeaving(null);
  }, [account]);

  useEffect(() => {
    let live = true;
    void loadAccount(account)
      .then((a) => {
        if (!live) return;
        setEmail(a.email);
        setProfile((p) => a.profile ?? p);
        setDevices(a.devices);
        setMe(a.me);
        setDeletesAt(a.deletesAt);
      })
      .catch((err) => console.error("Couldn't load account", err));
    return () => void (live = false);
  }, [account, status.kind]);

  const saveProfile = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const res = await saveHandle(account, handle, name);
      if (!res.ok) return toast(res.message);
      setProfile(res.profile);
    } finally {
      setBusy(false);
    }
  };

  const leave = async (how: "keep" | "remove") => {
    if (busy) return;
    const everywhere = leaving === "everywhere";
    setBusy(true);
    try {
      // Stop a published focus session first: afterwards there is no session to clear it with (SOC-18).
      await setFocus(null).catch(() => undefined);
      await signOut(how, everywhere);
      setLeaving(null);
      toast(how === "keep" ? "Signed out. Your data stays on this device." : "Signed out and removed this device's data. A backup was kept.");
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const res = await deleteAccount();
      setLeaving(null);
      toast(res.message);
    } finally {
      setBusy(false);
    }
  };
  const keep = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const err = await keepAccount(account);
      if (err) return toast(err);
      setDeletesAt(null);
      toast("Your account won't be deleted.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      {status.kind === "syncing" && !health.pushedAt && (
        <div className="card flex items-center gap-2 p-3" role="status">
          <Spinner />
          <span className="tabular-nums">{progress ? progressText(progress) : "Signed in. Syncing…"}</span>
        </div>
      )}
      {deletesAt && (
        <div className="card space-y-2 p-3" role="alert">
          <p>
            This account will be deleted on {deletesAt.toLocaleDateString([], { day: "numeric", month: "long" })}, with everything synced to it.
          </p>
          <button type="button" disabled={busy} onClick={() => void keep()} className="btn btn-primary">
            Keep my account
          </button>
        </div>
      )}
      {profile && !profile.handle ? (
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            void saveProfile();
          }}
        >
          <p className="font-medium">Choose your handle</p>
          <p className="text-[length:var(--fs-sm)] text-fg-2">Friends will find you by it later. You can change it once every 30 days.</p>
          <div className="flex flex-wrap gap-2">
            <label className="input-wrap w-48 gap-0.5">
              <span className="text-muted" aria-hidden>
                @
              </span>
              <input value={handle} onChange={(e) => setHandle(e.target.value.replace(/^\s*@+/, ""))} placeholder="handle" aria-label="Handle" autoCapitalize="none" autoCorrect="off" spellCheck={false} />
            </label>
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Display name" aria-label="Display name" className="input w-48" />
            <button type="submit" disabled={busy} className="btn btn-primary">
              Save
            </button>
          </div>
        </form>
      ) : (
        <div>
          <p className="font-medium">{profile?.display_name ?? "…"}</p>
          <p className="text-[length:var(--fs-sm)] text-fg-2">
            {profile?.handle ? `@${profile.handle} · ` : ""}
            {email}
          </p>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-fg-2" aria-live="polite">
          {statusText(status)}
        </span>
        <button type="button" disabled={status.kind === "syncing"} onClick={() => void syncNow()} className={btn}>
          Sync now
        </button>
      </div>
      {(health.pending > 0 || health.pushedAt) && (
        <p className="text-[length:var(--fs-sm)] text-fg-2 tabular-nums">
          {health.pending > 0 &&
            `${health.pending} ${health.pending === 1 ? "change" : "changes"} waiting to sync${health.oldest ? `, the oldest from ${new Date(health.oldest).toLocaleString()}` : ""}. `}
          {health.pushedAt && `Last sent ${new Date(health.pushedAt).toLocaleString()}.`}
        </p>
      )}

      {devices.length > 0 && (
        <div>
          <p className="t-label mb-1 text-muted">Signed-in devices</p>
          <ul className="space-y-1 text-[length:var(--fs-sm)] text-fg-2">
            {devices.map((d) => (
              <li key={d.id} className="tabular-nums">
                {d.platform ?? "Device"}
                {d.id === me ? " (this device)" : ` · last seen ${new Date(d.last_seen).toLocaleString()}`}
              </li>
            ))}
          </ul>
        </div>
      )}

      {issues.length > 0 && (
        <div>
          <div className="mb-1 flex items-center justify-between">
            <p className="t-label text-muted">Sync issues</p>
            <button type="button" className="btn btn-ghost" onClick={() => void clearSyncIssues()}>
              Clear
            </button>
          </div>
          <ul className="space-y-1 text-[length:var(--fs-sm)] text-fg-2">
            {issues.slice(0, 10).map((i, n) => (
              <li key={n}>
                {new Date(i.at).toLocaleString()}: a change to {i.tbl.replace(/_/g, " ")} wasn't synced ({i.reason === "quota_exceeded" ? "this account is over its storage limit for synced data; delete some items to make room" : i.reason}).
              </li>
            ))}
          </ul>
        </div>
      )}

      {leaving === "delete" ? (
        <div className="space-y-2">
          <p className="font-medium">Delete your account?</p>
          <p className="text-[length:var(--fs-sm)] text-fg-2">
            Every device is signed out, and in 7 days your account and everything synced to it are deleted for good. Signing in before then lets you keep it. This device keeps its own copy of your data.
          </p>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy} onClick={() => void remove()} className="btn btn-danger">
              Delete account
            </button>
            <button type="button" disabled={busy} onClick={() => setLeaving(null)} className={btn}>
              Cancel
            </button>
          </div>
        </div>
      ) : leaving ? (
        <div className="space-y-2">
          <p className="font-medium">Keep a copy of your data on this device?</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy} onClick={() => void leave("keep")} className="btn btn-primary">
              Keep a copy
            </button>
            <button type="button" disabled={busy} onClick={() => void leave("remove")} className="btn btn-danger">
              Remove from this device
            </button>
            <button type="button" disabled={busy} onClick={() => setLeaving(null)} className={btn}>
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setLeaving("here")} className={btn}>
            Sign out
          </button>
          <button type="button" onClick={() => setLeaving("everywhere")} className={btn}>
            Sign out everywhere
          </button>
          {!deletesAt && (
            <button type="button" onClick={() => setLeaving("delete")} className="btn btn-ghost text-danger">
              Delete account
            </button>
          )}
        </div>
      )}
    </div>
  );
}
