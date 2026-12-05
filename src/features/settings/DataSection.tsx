import { CalendarPlus, Download, FileJson, FileSpreadsheet, ListPlus, Upload } from "lucide-react";
import { useEffect, useState } from "react";
import { Logo } from "../../components/Logo";
import { isTauri, write } from "../../db/client";
import { autoBackupSettings, backupNow, chooseBackupFolder, exportBackup, hasBackupPassphrase, importIcs, listCloudBackups, parseBackupText, pickFile, readBackup, readCloudBackup, restoreBackup, restorePassphrase, saveAutoBackupSettings, setBackupPassphrase, snapshotDatabase, useDefaultBackupFolder } from "../../db/backup";
import { ACCENT_PRESETS } from "../../domain/color";
import { tasksToCsv } from "../../domain/csv";
import { tasksToJson } from "../../domain/export";
import { toIcs } from "../../domain/ics";
import { useSync } from "../../lib/sync/engine";
import { deleteEvents, deleteTasks, purgeTasks, removeFolder, removeList, removeTag, useData } from "../../stores/data";
import { replaceSessions, useFocus } from "../../stores/focus";
import { removeGroup, removeHabit, useHabits } from "../../stores/habits";
import { usePlan } from "../../stores/plan";
import { removeSubscription, useSubscriptions } from "../../stores/subscriptions";
import { dataDirLabel } from "../../lib/platform";
import { useAppVersion } from "../../lib/updater";
import { INBOX_ID } from "../../domain/types";
import { confirm, toast } from "../../stores/ui";
import { SiteLink } from "./SiteLink";
import { startExternalImport } from "../tasks/startExternalImport";

const btn = "btn btn-secondary";

/** Backup export / restore and one-time .ics import. */
export function DataSection() {
  const [busy, setBusy] = useState(false);
  const run = (fn: () => Promise<void>) => async () => {
    if (busy) return;
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      console.error(err);
      toast(`Something went wrong: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(false);
    }
  };

  const exportIt = run(async () => {
    const path = await exportBackup();
    if (path) toast(`Backup saved to ${path}`);
  });

  /** Ask for a file name, then write `contents()`; returns the path or null when cancelled. */
  const saveText = async (ext: string, base: string, contents: () => string) => {
    const { invoke } = await import("@tauri-apps/api/core");
    const path = await invoke<string | null>("pick_path", { save: true, name: ext.toUpperCase(), extensions: [ext], defaultName: `${base}-${new Date().toISOString().slice(0, 10)}.${ext}` });
    if (path) await invoke("write_text_file", { path, contents: contents() });
    return path;
  };

  const csvIt = run(async () => {
    const { lists, tags, tasks } = useData.getState();
    const all = Object.values(tasks);
    const path = await saveText("csv", "momentum-tasks", () => tasksToCsv(all, (id) => lists[id]?.name ?? "", (id) => tags[id]?.name ?? id));
    if (path) toast(`Exported ${all.filter((t) => !t.deletedAt).length} tasks to ${path}`);
  });

  const jsonIt = run(async () => {
    const { lists, tags, tasks, events } = useData.getState();
    const path = await saveText("json", "momentum-tasks", () => tasksToJson(Object.values(tasks), Object.values(lists), (id) => tags[id]?.name ?? id, Object.values(events)));
    if (path) toast(`Exported tasks and lists to ${path}`);
  });

  const icsOut = run(async () => {
    const { tasks, events } = useData.getState();
    const path = await saveText("ics", "momentum-calendar", () => toIcs(Object.values(tasks), Object.values(events)));
    if (path) toast(`Exported dated tasks and your events to ${path}`);
  });

  const [auto, setAuto] = useState(autoBackupSettings);
  const changeAuto = (next: typeof auto) => (saveAutoBackupSettings(next), setAuto(next));
  const backupIt = run(async () => {
    const path = await backupNow();
    setAuto(autoBackupSettings());
    toast(`Backup saved to ${path}`);
  });

  const [pass, setPass] = useState("");
  const [hasPass, setHasPass] = useState(false); // is a passphrase in the keychain (independent of the Encrypt toggle)
  useEffect(() => {
    if (isTauri) void hasBackupPassphrase().then(setHasPass, () => {});
  }, []);
  const [cloudList, setCloudList] = useState<string[] | null>(null);
  const [cloudPick, setCloudPick] = useState("");
  const signedIn = useSync((s) => s.account) !== null;

  const folderIt = run(async () => {
    const path = await chooseBackupFolder();
    if (path) setAuto(autoBackupSettings());
  });
  const defaultFolderIt = run(async () => {
    await useDefaultBackupFolder();
    setAuto(autoBackupSettings());
  });
  const savePassIt = run(async () => {
    if (!pass && hasPass) {
      if (!(await confirm("Remove backup passphrase?", "New backups won't be encrypted and cloud backups will be turned off. Existing encrypted backups still need this passphrase to restore.", "Remove"))) return;
    }
    await setBackupPassphrase(pass);
    setHasPass(!!pass);
    if (!pass) changeAuto({ ...autoBackupSettings(), encrypt: false, cloud: false });
    setPass("");
    toast(pass ? "Passphrase saved in this computer's keychain. Keep a copy: without it an encrypted backup can't be opened." : "Passphrase removed. New backups won't be encrypted.");
  });
  const toggleEncrypt = (on: boolean) =>
    run(async () => {
      if (on && !(await hasBackupPassphrase())) return toast("Type a passphrase and press Save passphrase first.");
      changeAuto({ ...autoBackupSettings(), encrypt: on });
    })();

  /** Confirm with the counts, then replace everything with the validated backup. */
  const restoreFrom = async (r: Awaited<ReturnType<typeof parseBackupText>>, path: string, what: string) => {
    if (!r.ok) return toast(r.error);
    const d = r.data;
    const summary = `${d.tasks.length} tasks, ${d.lists.length - 1} lists, ${d.events.length} events, ${d.habits.length} habits${r.dropped ? ` (${r.dropped} unreadable rows skipped)` : ""}.`;
    if (!(await confirm(`Replace all data with ${what}?`, `${summary} Everything currently in Momentum is replaced. A copy of the current database is saved first.`, "Replace"))) return;
    const snapshot = await restoreBackup(d, path);
    toast(`Backup restored. Previous data saved to ${snapshot}`);
  };

  const importIt = run(async () => {
    const path = await pickFile(["zip", "json"], "Momentum backup");
    if (!path) return;
    await restoreFrom(await readBackup(path, await restorePassphrase(pass)), path, "this backup");
  });

  const cloudLoadIt = run(async () => {
    const names = await listCloudBackups();
    setCloudList(names);
    setCloudPick(names[0] ?? "");
    if (!names.length) toast("No cloud backups yet.");
  });
  const cloudRestoreIt = run(async () => {
    if (!cloudPick) return;
    await restoreFrom(await readCloudBackup(cloudPick, await restorePassphrase(pass)), "cloud.json", "this cloud backup");
  });

  const icsIt = run(async () => {
    const path = await pickFile(["ics"], "Calendar file");
    if (!path) return;
    const { count, skipped } = await importIcs(path, ACCENT_PRESETS[1].hex);
    toast(`Imported ${count} event${count === 1 ? "" : "s"}${skipped ? `, skipped ${skipped}` : ""}. They're read-only; re-importing the same file updates them.`);
  });

  const [typed, setTyped] = useState("");
  const armed = typed.trim().toUpperCase() === "DELETE";
  const syncNote = signedIn ? " You are signed in: these deletions sync to your account and your other devices as deletions, not as a wipe of the account. Anything you haven't synced yet is deleted there too." : " Not signed in: nothing else is affected.";
  const resetTasks = run(async () => {
    const ids = Object.values(useData.getState().tasks).filter((t) => !t.deletedAt && !t.parentId).map((t) => t.id);
    if (!ids.length) return toast("There are no tasks to delete.");
    const body = `${ids.length} tasks and their subtasks move to Trash, where you can restore them for 30 days. Lists, events and habits stay.${syncNote}`;
    if (!(await confirm("Delete all tasks?", body, "Delete all tasks"))) return;
    deleteTasks(ids);
    setTyped("");
    toast(`${ids.length} tasks moved to Trash.`);
  });
  const resetAll = run(async () => {
    const body = `Permanently deletes every task (Trash too), list, folder, tag, event, calendar subscription, habit with its check-ins, focus session, plan block and activity log. Settings and your account stay. A copy of the database is saved first.${syncNote} This can't be undone from inside Momentum.`;
    if (!(await confirm("Delete all data?", body, "Delete all data"))) return;
    const snapshot = isTauri ? await snapshotDatabase("before-reset") : null;
    Object.keys(useSubscriptions.getState().subs).forEach(removeSubscription);
    const d = useData.getState();
    Object.keys(d.lists).filter((id) => id !== INBOX_ID).forEach(removeList);
    Object.keys(useData.getState().folders).forEach(removeFolder);
    Object.keys(d.tags).forEach(removeTag);
    deleteEvents(Object.keys(useData.getState().events));
    purgeTasks(Object.keys(useData.getState().tasks));
    const h = useHabits.getState();
    Object.keys(h.habits).forEach(removeHabit);
    Object.keys(h.groups).forEach(removeGroup);
    replaceSessions([]);
    useFocus.setState({ timer: { status: "idle" }, pick: { taskId: null, subIds: [] } });
    usePlan.setState({ blocks: {}, unplaced: [], warnings: [] });
    await write(["DELETE FROM focus_sessions"], ["DELETE FROM plan_blocks"], ["DELETE FROM task_activity"]);
    setTyped("");
    toast(snapshot ? `All data deleted. A copy was saved to ${snapshot}` : "All data deleted.");
  });

  return (
    <div className="space-y-3">
      {!isTauri && <p className="text-xs text-muted">Backups and imports work in the desktop app.</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={!isTauri || busy} onClick={exportIt} className={btn}>
          <Download size={15} /> Export backup (.zip)
        </button>
        <button type="button" disabled={!isTauri || busy} onClick={csvIt} className={btn}>
          <FileSpreadsheet size={15} /> Export tasks (.csv)
        </button>
        <button type="button" disabled={!isTauri || busy} onClick={jsonIt} className={btn}>
          <FileJson size={15} /> Export tasks (.json)
        </button>
        <button type="button" disabled={!isTauri || busy} onClick={icsOut} className={btn}>
          <CalendarPlus size={15} /> Export calendar (.ics)
        </button>
        <button type="button" disabled={!isTauri || busy} onClick={importIt} className={btn}>
          <Upload size={15} /> Restore from backup
        </button>
        <button type="button" disabled={!isTauri || busy} onClick={icsIt} className={btn}>
          <CalendarPlus size={15} /> Import calendar (.ics)
        </button>
        <button type="button" disabled={!isTauri || busy} onClick={() => void startExternalImport()} className={btn}>
          <ListPlus size={15} /> Import from another app
        </button>
      </div>
      <p className="text-xs text-muted">
        Import takes Todoist (CSV or JSON), TickTick (CSV), Google Tasks (Takeout JSON) and Reminders (.ics). Microsoft To Do and Things don&apos;t offer a file export we can read: select the tasks in the app, copy them, and use Import tasks to paste the list (indented lines become subtasks).
      </p>
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <label className="flex items-center gap-2">
          <input type="checkbox" disabled={!isTauri} checked={auto.on} onChange={(e) => changeAuto({ ...auto, on: e.target.checked })} />
          Back up automatically every day
        </label>
        <label className="flex items-center gap-2 text-fg-2">
          Keep
          <input type="number" min={1} max={60} disabled={!isTauri} value={auto.keep} onChange={(e) => changeAuto({ ...auto, keep: Math.min(60, Math.max(1, Math.floor(Number(e.target.value)) || 1)) })} className="input w-16 tabular-nums" aria-label="Automatic backups to keep" />
        </label>
        <button type="button" disabled={!isTauri || busy} onClick={backupIt} className={btn}>
          Back up now
        </button>
        <span className="text-xs text-muted tabular-nums">{auto.last ? `Last backup ${new Date(auto.last).toLocaleString()}` : "No automatic backup yet"}</span>
      </div>
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <span className="text-fg-2">
          Backup folder: <span className="tabular-nums">{auto.folder ?? "the app's backups folder"}</span>
        </span>
        <button type="button" disabled={!isTauri || busy} onClick={folderIt} className={btn}>
          Choose folder
        </button>
        {auto.folder && (
          <button type="button" disabled={busy} onClick={defaultFolderIt} className={btn}>
            Use default
          </button>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <label className="flex items-center gap-2">
          <input type="checkbox" disabled={!isTauri} checked={auto.encrypt} onChange={(e) => void toggleEncrypt(e.target.checked)} />
          Encrypt backups
        </label>
        <input type="password" autoComplete="off" value={pass} onChange={(e) => setPass(e.target.value)} placeholder="Passphrase" className="input w-48" aria-label="Backup passphrase" />
        <button type="button" disabled={!isTauri || busy || (!pass && !hasPass)} onClick={savePassIt} className={btn}>
          {pass ? "Save passphrase" : "Remove passphrase"}
        </button>
        <span className="text-xs text-muted">Also used when you restore an encrypted backup. Attached images in a .zip aren&apos;t encrypted.</span>
      </div>
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <label className="flex items-center gap-2">
          <input type="checkbox" disabled={!isTauri || !signedIn || !auto.encrypt} aria-describedby={!signedIn || !auto.encrypt ? "cloud-hint" : undefined} checked={auto.cloud && auto.encrypt && signedIn} onChange={(e) => changeAuto({ ...auto, cloud: e.target.checked })} />
          Also keep a copy in my account
        </label>
        {!signedIn && <span id="cloud-hint" className="text-xs text-muted">Sign in to turn this on.</span>}
        {signedIn && !auto.encrypt && <span id="cloud-hint" className="text-xs text-muted">Turn on Encrypt backups first: cloud copies are always encrypted.</span>}
        {signedIn && !cloudList && (
          <button type="button" disabled={busy} onClick={cloudLoadIt} className={btn}>
            Restore from cloud
          </button>
        )}
        {signedIn && cloudList && cloudList.length > 0 && (
          <>
            <select className="input" value={cloudPick} onChange={(e) => setCloudPick(e.target.value)} aria-label="Cloud backup">
              {cloudList.map((n) => (
                <option key={n} value={n}>
                  {n.replace(/^momentum-auto-|\.json$/g, "")}
                </option>
              ))}
            </select>
            <button type="button" disabled={busy} onClick={cloudRestoreIt} className={btn}>
              Restore this one
            </button>
          </>
        )}
      </div>
      <p className="text-xs text-muted">
        Your data lives on this computer in <span className="tabular-nums">{dataDirLabel}</span>, and syncs to your account when you sign in. The database is copied to its <span className="tabular-nums">backups</span> folder automatically before every upgrade.
      </p>
      <div className="space-y-2 rounded-card border border-danger p-3">
        <h3 className="t-label text-danger">Reset</h3>
        <p className="text-sm text-fg-2">Export a backup first if you might want this data back. Type DELETE to unlock the buttons.</p>
        <div className="flex flex-wrap items-center gap-2">
          <input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="DELETE" autoComplete="off" className="input w-32" aria-label="Type DELETE to confirm" />
          <button type="button" disabled={!armed || busy} onClick={resetTasks} className="btn btn-secondary text-danger">
            Delete all tasks
          </button>
          <button type="button" disabled={!armed || busy || !isTauri} onClick={resetAll} className="btn btn-secondary text-danger">
            Delete all data
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * The privacy promise (D268), also in the README. Each line was checked against the code for v1.3:
 * no crash reporting, and analytics only if you opt in (D400); the clipboard is only written (copy buttons) or read from a paste
 * you make; Settings → Data → Export holds every task, list, event, subscription, habit and focus
 * session; nothing needs an account; there is no built-in AI, agents come in through `momentum mcp`.
 */
const PRIVACY_PROMISE = [
  "No tracking or crash reports. Anonymous usage counts only if you say yes (below), never your tasks.",
  "Never reads your clipboard. Only a paste you make goes in.",
  "A full export of everything, any time, in Settings → Data.",
  "Works without an account. Sync is optional.",
  "No AI built in. If you want one, connect your own agent (AI agents).",
  "Works offline. It goes online only to check for updates, to download the voice model if you ask, to fetch calendars you subscribe to, to send a problem report you write, to send usage counts if you turned them on, and, once you sign in, for sync, sharing, note images, cloud backups, connected calendars and the webhook you set up.",
];

export function AboutSection() {
  const version = useAppVersion() ?? "dev";
  return (
    <div className="flex items-center gap-4">
      <Logo size={64} />
      <div>
        <div className="t-title">Momentum</div>
        <div className="tabular-nums text-xs text-muted">Version {version}</div>
        <div className="mt-1 text-xs text-fg-2">A local-first planner for tasks, calendar, habits and focus. It works offline, and your data stays on this device unless you sign in to use sync and the other online features. MIT licensed.</div>
        <ul className="mt-2 list-disc space-y-0.5 pl-4 text-xs text-fg-2" aria-label="Our privacy promise">
          {PRIVACY_PROMISE.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
        <div className="mt-1 flex gap-3 text-xs">
          <SiteLink page="terms.html">Terms</SiteLink>
          <SiteLink page="privacy.html">Privacy policy</SiteLink>
        </div>
        <div className="mt-1 text-xs text-muted">Created by prpiece and d1.</div>
      </div>
    </div>
  );
}
