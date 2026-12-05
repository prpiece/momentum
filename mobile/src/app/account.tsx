import { useEffect, useState } from "react";
import { useNetworkState } from "expo-network";
import { Alert, Linking, StyleSheet, Switch, TextInput, View } from "react-native";
import { deleteAccount, keepAccount, loadAccount, saveHandle, sendCode, statusText, verifyCode, type AccountInfo, type OtherAccountChoice } from "@core/lib/sync/account";
import { progressText, waitingNote } from "@core/domain/sync";
import { useResendWait } from "@core/lib/useResendWait";
import { loadSignIn } from "@core/lib/sync/signInMemory";
import { signOut, syncNow, useSync } from "@core/lib/sync/engine";
import { syncConfigured } from "@core/lib/sync/supabase";
import { setFocus } from "@core/lib/sync/social";
import { toast } from "@core/stores/toast";
import { useColors, type Colors } from "@/theme";
import { KeyboardScroll } from "@/ui/KeyboardScroll";
import { Button as KitButton, Field as KitField, Text } from "@/ui/kit";

const SITE = "https://prpiece.github.io/momentum/";

/** C4: sign in with an email code, choose a handle, see sync status and devices. Plain; designed later. */
export default function Account() {
  const c = useColors();
  const account = useSync((s) => s.account);
  if (!syncConfigured) return <Text style={[styles.page, { color: c.fg }]}>Sync isn't set up in this build.</Text>;
  return <KeyboardScroll contentContainerStyle={styles.page}>{account ? <SignedIn account={account} c={c} /> : <SignIn c={c} />}</KeyboardScroll>;
}

/** Resolves true for the first button, false for the second. */
const ask = (title: string, body: string, yes: string, no: string) =>
  new Promise<boolean>((resolve) => Alert.alert(title, body, [{ text: no, onPress: () => resolve(false), style: "cancel" }, { text: yes, onPress: () => resolve(true) }], { cancelable: false }));

function SignIn({ c }: { c: Colors }) {
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sentAt, setSentAt] = useState<number | null>(null);
  const [problem, setProblem] = useState<{ message: string; expired: boolean } | null>(null);
  const wait = useResendWait(sentAt);
  const offline = useNetworkState().isConnected === false;
  const canSend = agreed && email.includes("@") && !busy;
  const canVerify = /^\d{6}$/.test(code.trim()) && !busy;

  const send = async () => {
    setBusy(true);
    const error = await sendCode(email);
    setBusy(false);
    if (error) return toast(error);
    setSentAt(Date.now());
    setProblem(null);
    setCode("");
    setSent(true);
  };
  // Back from a killed app: the email, consent and (while the code is valid) the code step.
  useEffect(() => {
    void loadSignIn().then((s) => {
      setEmail(s.email);
      setAgreed(s.consented);
      setSent(s.pending);
    });
  }, []);
  const verify = async (token: string) => {
    setBusy(true);
    const { ok, message, reason, synced } = await verifyCode(email, token, () =>
      new Promise<OtherAccountChoice>((resolve) =>
        Alert.alert(
          "Add this phone's data to your account?",
          "The data here belongs to another account. Add it to the account you're signing in to, or remove it from this phone (a backup is kept).",
          [
            { text: "Cancel", style: "cancel", onPress: () => resolve("cancel") },
            { text: "Remove it", style: "destructive", onPress: () => resolve("wipe") },
            { text: "Add it", onPress: () => resolve("merge") },
          ],
          { cancelable: true, onDismiss: () => resolve("cancel") },
        ),
      ),
    );
    setBusy(false);
    toast(message);
    setProblem(ok ? null : { message, expired: reason === "expired" });
    void synced?.then(toast);
  };
  // The sixth digit signs in; no separate tap.
  const typeCode = (t: string) => {
    setCode(t);
    if (/^\d{6}$/.test(t.trim()) && !busy) void verify(t);
  };

  return (
    <View style={styles.stack}>
      <Text variant="secondary" style={{ color: c.fg2 }}>Sign in to keep your tasks, habits and settings in step with your computer. Without an account, Momentum works offline on this phone.</Text>
      {offline ? <Text variant="meta" style={{ color: c.fg2 }}>You're offline. Signing in needs a connection; Momentum keeps working on this phone.</Text> : null}
      {!sent ? (
        <>
          <Field c={c} value={email} onChangeText={setEmail} placeholder="you@example.com" keyboardType="email-address" autoComplete="email" textContentType="emailAddress" onSubmitEditing={() => canSend && void send()} />
          <View style={styles.consent}>
            <Switch value={agreed} onValueChange={setAgreed} accessibilityLabel="I'm 13 or older and accept the Terms and Privacy policy" />
            <Text variant="meta" style={{ color: c.fg2, flex: 1 }}>
              I'm 13 or older and I accept the{" "}
              <Text style={{ color: c.accent }} onPress={() => void Linking.openURL(`${SITE}terms.html`)}>
                Terms
              </Text>{" "}
              and the{" "}
              <Text style={{ color: c.accent }} onPress={() => void Linking.openURL(`${SITE}privacy.html`)}>
                Privacy policy
              </Text>
              .
            </Text>
          </View>
          <Button c={c} label={busy ? "Sending…" : "Email me a code"} onPress={send} disabled={!canSend} busy={busy} />
        </>
      ) : (
        <>
          <Text variant="meta" style={{ color: c.fg2 }}>We sent a 6-digit code to {email.trim()}. The code lasts 10 minutes.</Text>
          <Field c={c} value={code} onChangeText={typeCode} placeholder="123456" keyboardType="number-pad" autoComplete="one-time-code" textContentType="oneTimeCode" onSubmitEditing={() => canVerify && void verify(code)} />
          {problem ? (
            <Text variant="meta" style={{ color: c.danger }} accessibilityRole="alert">
              {problem.message}
            </Text>
          ) : null}
          <Button c={c} label={busy ? "Signing in…" : "Sign in"} onPress={() => verify(code)} disabled={!canVerify} busy={busy} />
          <Button c={c} label={wait > 0 ? `Send a new code in ${wait} s` : "Send a new code"} onPress={send} disabled={busy || wait > 0} secondary={!problem?.expired} />
          <Button c={c} label="Use another email" onPress={() => setSent(false)} secondary />
        </>
      )}
    </View>
  );
}

function SignedIn({ account, c }: { account: string; c: Colors }) {
  const status = useSync((s) => s.status);
  const health = useSync((s) => s.health);
  const progress = useSync((s) => s.progress);
  const waiting = waitingNote(health, status.kind === "offline", Date.now());
  const [info, setInfo] = useState<AccountInfo | null>(null);
  const [handle, setHandle] = useState("");
  const [name, setName] = useState("");

  useEffect(() => {
    let live = true;
    void loadAccount(account).then((a) => live && setInfo(a));
    return () => void (live = false);
  }, [account, status.kind]);

  const save = async () => {
    const res = await saveHandle(account, handle, name);
    if (!res.ok) return toast(res.message);
    setInfo((i) => i && { ...i, profile: res.profile });
  };
  const leave = async () => {
    const choice = await new Promise<"keep" | "remove" | null>((resolve) =>
      Alert.alert(
        "Sign out",
        "Keep a copy of your data on this phone, or remove it? Your account keeps everything either way.",
        [
          { text: "Cancel", style: "cancel", onPress: () => resolve(null) },
          { text: "Remove it", style: "destructive", onPress: () => resolve("remove") },
          { text: "Keep a copy", onPress: () => resolve("keep") },
        ],
        { cancelable: true, onDismiss: () => resolve(null) },
      ),
    );
    if (!choice) return;
    await setFocus(null).catch(() => undefined); // Friends stop seeing a focus this device can no longer end (SOC-18).
    await signOut(choice);
    toast(choice === "keep" ? "Signed out. Your data stays on this phone." : "Signed out and removed this phone's data. A backup was kept.");
  };

  const remove = async () => {
    const yes = await ask(
      "Delete your account?",
      "Every device is signed out, and in 7 days your account and everything synced to it are deleted for good. Signing in before then lets you keep it. This phone keeps its own copy of your data.",
      "Delete account",
      "Cancel",
    );
    if (!yes) return;
    if (!(await ask("Really delete your account?", "This is your last chance to cancel. After 7 days it can't be undone.", "Yes, delete it", "Keep my account"))) return;
    const res = await deleteAccount();
    toast(res.message);
  };
  const keep = async () => {
    const err = await keepAccount(account);
    if (err) return toast(err);
    setInfo((i) => i && { ...i, deletesAt: null });
    toast("Your account won't be deleted.");
  };

  return (
    <View style={styles.stack}>
      {info?.deletesAt ? (
        <View style={[styles.banner, { backgroundColor: c.surface2 }]}>
          <Text variant="secondary" style={{ color: c.fg }}>
            This account will be deleted on {info.deletesAt.toLocaleDateString([], { day: "numeric", month: "long" })}, with everything synced to it.
          </Text>
          <Button c={c} label="Keep my account" onPress={keep} />
        </View>
      ) : null}
      {info?.profile && !info.profile.handle ? (
        <>
          <Text variant="heading" style={{ color: c.fg }}>Choose your handle</Text>
          <Text variant="meta" style={{ color: c.fg2 }}>Friends will find you by it later. You can change it once every 30 days.</Text>
          <View style={[styles.field, styles.handle, { backgroundColor: c.surface, borderColor: c.border }]}>
            <Text style={{ color: c.muted, fontSize: 16 }}>@</Text>
            <TextInput value={handle} onChangeText={(t) => setHandle(t.replace(/^\s*@+/, ""))} placeholder="handle" placeholderTextColor={c.muted} autoCapitalize="none" autoCorrect={false} style={[styles.handleInput, { color: c.fg }]} />
          </View>
          <Field c={c} value={name} onChangeText={setName} placeholder="Display name" />
          <Button c={c} label="Save" onPress={save} />
        </>
      ) : (
        <View>
          <Text variant="heading" style={{ color: c.fg }}>{info?.profile?.display_name ?? "…"}</Text>
          <Text variant="meta" style={{ color: c.fg2 }}>
            {info?.profile?.handle ? `@${info.profile.handle} · ` : ""}
            {info?.email}
          </Text>
        </View>
      )}
      <Text variant="secondary" style={{ color: c.fg2 }} accessibilityLiveRegion="polite">
        {progress ? progressText(progress) : statusText(status)}
      </Text>
      {waiting ? <Text variant="meta" style={{ color: c.fg2 }}>{waiting}</Text> : null}
      <Button c={c} label="Sync now" onPress={() => void syncNow()} secondary />
      <Text variant="label" style={{ color: c.muted }}>Signed-in devices</Text>
      {info?.devices.map((d) => (
        <Text key={d.id} style={[styles.body, { color: c.fg }]}>
          {d.platform ?? "Device"}
          {d.id === info.me ? " (this phone)" : ` · last synced ${new Date(d.last_seen).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}`}
        </Text>
      ))}
      <Button c={c} label="Sign out" onPress={leave} secondary />
      {info && !info.deletesAt ? (
        <Button c={c} label="Delete account" onPress={remove} secondary />
      ) : null}
    </View>
  );
}

const Field = ({ c: _c, ...props }: { c: Colors } & React.ComponentProps<typeof TextInput>) => <KitField autoCapitalize="none" autoCorrect={false} {...props} />;

/** Kit button with this screen's `secondary`/`busy` flags; a busy button reads as disabled and its label already says why. */
const Button = ({ c: _c, secondary, busy, ...p }: { c: Colors; label: string; onPress: () => unknown; disabled?: boolean; secondary?: boolean; busy?: boolean }) => <KitButton {...p} disabled={p.disabled || busy} kind={secondary ? "secondary" : "primary"} />;

const styles = StyleSheet.create({
  page: { padding: 16 },
  stack: { gap: 12 },
  banner: { borderRadius: 12, padding: 12, gap: 12 },
  heading: { fontSize: 18, fontWeight: "600" },
  body: { fontSize: 15 },
  small: { fontSize: 13 },
  label: { fontSize: 12, fontWeight: "600", marginTop: 8 },
  consent: { flexDirection: "row", alignItems: "center", gap: 8 },
  field: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, height: 48, fontSize: 16 },
  handle: { flexDirection: "row", alignItems: "center", gap: 2 },
  handleInput: { flex: 1, fontSize: 16, height: "100%" },
  button: { height: 48, borderRadius: 8, flexDirection: "row", alignItems: "center", justifyContent: "center" },
  spin: { marginRight: 8 },
});
