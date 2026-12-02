import { useCallback, useEffect, useState } from "react";
import { Alert, ScrollView, Share, StyleSheet, View } from "react-native";
import { hhmm } from "@core/domain/dates";
import { accessLabel, levelOf, LEVELS, withLevel, withToggle, type AgentGrant } from "@core/domain/agentPermissions";
import { useSync } from "@core/lib/sync/engine";
import * as api from "@core/lib/sync/social";
import { toast } from "@core/stores/toast";
import { GUTTER, useColors } from "@/theme";
import { Button, Label, LoadState, NavRow, Text } from "@/ui/kit";
import { pickDate } from "@/ui/pickDate";
import { choose } from "@/ui/Sheet";
import { run } from "@/social/actions";

const CODE_MS = 10 * 60_000;
const SOURCE = { discord: "Discord", slack: "Slack", telegram: "Telegram" } as const;
/** The access choices on a sheet (D379): the presets that aren't current, then the Calendar and Delete toggles. */
const accessChoices = (a: api.Access, kind: AgentGrant["kind"]) => [
  ...LEVELS.filter((l) => l.value !== levelOf(a.scopes)).map((l) => ({ value: { scopes: withLevel(a.scopes, l.value, kind), confirmDelete: a.confirmDelete }, label: l.label, icon: "lock" as const })),
  { value: { scopes: withToggle(a.scopes, "calendar", !a.scopes.includes("calendar")), confirmDelete: a.confirmDelete }, label: a.scopes.includes("calendar") ? "Stop seeing the calendar" : "Allow seeing the calendar", icon: "calendar" as const },
  { value: { scopes: withToggle(a.scopes, "delete", !a.scopes.includes("delete")), confirmDelete: a.confirmDelete }, label: a.scopes.includes("delete") ? "Stop deleting" : "Allow deleting (asks first)", icon: "trash" as const },
];

const clock = (ms: number) => `${Math.floor(ms / 60_000)}:${String(Math.floor((ms % 60_000) / 1000)).padStart(2, "0")}`;

/** Settings → Connections (v1.4, D263): link a chat with a one-time code, set each chat's Digest, and the webhook. */
export default function Connections() {
  const c = useColors();
  const account = useSync((s) => s.account);
  const [chats, setChats] = useState<api.Connection[]>([]);
  const [webhook, setWebhook] = useState<boolean | null>(null);
  const [secret, setSecret] = useState<string | null>(null);
  const [access, setAccess] = useState<api.Access | null>(null);
  const [agents, setAgents] = useState<api.RemoteAgent[]>([]);
  const [code, setCode] = useState<{ value: string; until: number } | null>(null);
  const [loaded, setLoaded] = useState<"loading" | "ok" | "error">("loading");
  const [now, setNow] = useState(Date.now());

  const reload = useCallback(async () => {
    const [list, has, perm, mine] = await Promise.all([run(api.myConnections), run(api.hasWebhook), run(api.webhookAccess), run(api.myAgents)]);
    if (list) setChats(list);
    setLoaded((l) => (list ? "ok" : l === "ok" ? l : "error"));
    if (mine) setAgents(mine);
    if (perm !== undefined) setAccess(perm);
    if (has !== undefined) setWebhook(has);
  }, []);
  useEffect(() => void (account && reload()), [account, reload]);
  // While a code is showing: count down, and look for the new chat every few seconds.
  useEffect(() => {
    if (!code) return;
    const i = setInterval(() => {
      setNow(Date.now());
      if (Date.now() >= code.until) setCode(null);
    }, 1000);
    const poll = setInterval(() => void reload(), 5000);
    return () => (clearInterval(i), clearInterval(poll));
  }, [code, reload]);

  if (!account)
    return (
      <View style={{ padding: GUTTER }}>
        <Text variant="secondary" style={{ color: c.fg2 }}>
          Sign in under Account to connect Discord, Slack, Telegram or an agent. Agents on a computer are set up in the desktop app.
        </Text>
      </View>
    );

  const link = async () => {
    const value = await run(api.createLinkCode);
    if (value) {
      setNow(Date.now());
      setCode({ value, until: Date.now() + CODE_MS });
    }
  };
  const agent = async (x: api.RemoteAgent) => {
    const a = await choose(x.name, [
      ...(x.scopes.includes("delete") ? [{ value: "nodelete", label: "Stop deleting", icon: "trash" } as const] : []),
      ...(x.scopes.includes("write") ? [{ value: "read", label: "Read only", icon: "lock" } as const] : []),
      { value: "revoke", label: "Disconnect", icon: "x-circle", danger: true },
    ]);
    const narrowed = a === "nodelete" ? withToggle(x.scopes, "delete", false) : a === "read" ? withLevel(x.scopes, "read", "remote") : null;
    if (narrowed && (await run(() => api.narrowAgent(x.id, narrowed).then(() => true)))) void reload();
    if (a === "revoke")
      Alert.alert(`Disconnect ${x.name}?`, "Its next call is refused. Connect it again from the agent to use it.", [
        { text: "Cancel", style: "cancel" },
        { text: "Disconnect", style: "destructive", onPress: () => void run(() => api.revokeAgent(x.id).then(() => true)).then((ok) => void (ok && reload())) },
      ]);
  };
  const chat = async (x: api.Connection) => {
    const reads = x.scopes.includes("read");
    const a = await choose<api.Access | "time" | "off" | "remove">(`${SOURCE[x.source]}${x.label ? ` · ${x.label}` : ""}`, [
      ...accessChoices(x, "chat"),
      ...(reads ? [{ value: "time", label: x.digestTime ? "Change Digest time" : "Turn on Digest", icon: "sun" } as const] : []),
      ...(reads && x.digestTime ? [{ value: "off", label: "Turn off Digest", icon: "bell-off" } as const] : []),
      { value: "remove", label: "Remove", icon: "trash-2", danger: true },
    ]);
    if (a && typeof a === "object") {
      if (await run(() => api.setConnectionScopes(x.id, a).then(() => true))) void reload();
    } else if (a === "time") {
      const [h, m] = (x.digestTime ?? "08:00").split(":").map(Number);
      const d = new Date();
      d.setHours(h, m, 0, 0);
      const picked = await pickDate("time", d);
      if (picked && (await run(() => api.setDigest(x.id, hhmm(picked)).then(() => true)))) void reload();
    } else if (a === "off") {
      if (await run(() => api.setDigest(x.id, null).then(() => true))) void reload();
    } else if (a === "remove")
      Alert.alert("Remove this chat?", "It stops adding tasks and sending the Digest. You can link it again.", [
        { text: "Cancel", style: "cancel" },
        { text: "Remove", style: "destructive", onPress: () => void run(() => api.removeConnection(x.id).then(() => true)).then((ok) => void (ok && reload())) },
      ]);
  };
  const makeWebhook = async () => {
    if (webhook && !(await new Promise<boolean>((ok) => Alert.alert("Regenerate the webhook?", "The old secret stops working.", [{ text: "Cancel", style: "cancel", onPress: () => ok(false) }, { text: "Regenerate", style: "destructive", onPress: () => ok(true) }], { onDismiss: () => ok(false) })))) return;
    const s = await run(api.createWebhook);
    if (s) {
      setSecret(s);
      setWebhook(true);
    }
  };
  const left = code ? Math.max(0, code.until - now) : 0;
  const mono = { color: c.fg } as const; // the UI font, selectable: the timer font is for the timer only (DES-11)

  if (loaded !== "ok") return <LoadState error={loaded === "error"} onRetry={() => (setLoaded("loading"), void reload())} />;

  return (
    <ScrollView contentContainerStyle={{ paddingBottom: 32 }}>
      <Label inset>Link a chat</Label>
      <View style={st.block}>
        {code ? (
          <>
            <Text variant="display" accessibilityLabel={`Code ${code.value.split("").join(" ")}`} style={{ fontVariant: ["tabular-nums"], letterSpacing: 4 }}>
              {code.value}
            </Text>
            <Text variant="meta" style={{ color: c.muted }}>{`Expires in ${clock(left)}. Send it from the chat you want to link:`}</Text>
            <Text selectable style={mono}>{`Discord: /task link ${code.value}`}</Text>
            <Text selectable style={mono}>{`Slack: /momentum link ${code.value}`}</Text>
            <Text selectable style={mono}>{`Telegram: link ${code.value}`}</Text>
          </>
        ) : (
          <Text variant="secondary" style={{ color: c.fg2 }}>
            Get a one-time code, then send it to the Momentum bot in Discord, Slack or Telegram. Tasks you send from there land in your Inbox.
          </Text>
        )}
        <Button label={code ? "New code" : "Get a code"} icon="link" kind={code ? "secondary" : "primary"} onPress={link} />
      </View>

      <Label inset>Agents</Label>
      {agents.map((x) => (
        <NavRow key={x.id} icon="cpu" title={x.name} sub={`${accessLabel(x.scopes)} · ${x.lastUsedAt ? `Last used ${new Date(x.lastUsedAt).toLocaleDateString()}` : "Not used yet"}`} chevron="more-horizontal" onPress={() => void agent(x)} />
      ))}
      {agents.length ? null : (
        <Text variant="meta" style={{ color: c.muted, paddingHorizontal: GUTTER }}>
          No agents signed in to your account.
        </Text>
      )}

      <Label inset>Linked chats</Label>
      {chats.map((x) => (
        <NavRow key={x.id} icon="message-circle" title={`${SOURCE[x.source]}${x.label ? ` · ${x.label}` : ""}`} sub={`${accessLabel(x.scopes)} · ${x.digestTime ? `Digest at ${x.digestTime}` : "Digest off"}`} chevron="more-horizontal" onPress={() => void chat(x)} />
      ))}
      {chats.length ? null : (
        <Text variant="meta" style={{ color: c.muted, paddingHorizontal: GUTTER }}>
          No chats linked yet.
        </Text>
      )}

      <Label inset>Webhook</Label>
      <View style={st.block}>
        <Text variant="secondary" style={{ color: c.fg2 }}>
          A private address that adds a task to your Inbox from any service: POST {"{ \"text\": \"…\" }"} with the secret in the X-Webhook-Secret header. Anyone with the secret can add tasks, so keep it private.
        </Text>
        {webhook ? (
          <Text selectable variant="meta" style={{ color: c.fg }}>
            {`POST ${api.webhookEndpoint()}`}
          </Text>
        ) : null}
        {secret ? (
          <>
            <Text selectable variant="meta" style={{ color: c.fg }}>
              {`X-Webhook-Secret: ${secret}`}
            </Text>
            <Text variant="meta" style={{ color: c.muted }}>
              This is the only time the secret is shown. Press and hold it to copy, or share it.
            </Text>
            <Button label="Copy or share" icon="share" kind="secondary" onPress={() => void Share.share({ message: `${api.webhookEndpoint()}\nX-Webhook-Secret: ${secret}` })} />
          </>
        ) : null}
        {webhook ? (
          <Text selectable variant="meta" style={{ color: c.fg2 }}>
            {`Example:\ncurl -X POST ${api.webhookEndpoint()} \\\n  -H "X-Webhook-Secret: ${secret ?? "<your secret>"}" \\\n  -H "Content-Type: application/json" \\\n  -d '{"text":"Buy milk tomorrow"}'`}
          </Text>
        ) : null}
        {webhook === null ? null : webhook ? (
          <>
            {secret ? null : <Text variant="meta" style={{ color: c.muted }}>The webhook is on. Regenerate it to see a new secret; the old one stops working.</Text>}
            {access ? (
              <Button
                label={`Access: ${accessLabel(access.scopes)}`}
                icon="lock"
                kind="outline"
                onPress={async () => {
                  const next = await choose("Webhook access", accessChoices(access, "webhook"));
                  if (next && (await run(() => api.setWebhookScopes(next).then(() => true)))) setAccess(next);
                }}
              />
            ) : null}
            <Button label="Regenerate" icon="refresh-cw" kind="outline" onPress={makeWebhook} />
            <Button
              label="Delete webhook"
              icon="trash-2"
              kind="outline"
              onPress={() =>
                Alert.alert("Delete the webhook?", "Anything posting to it stops working.", [
                  { text: "Cancel", style: "cancel" },
                  { text: "Delete", style: "destructive", onPress: () => void run(() => api.deleteWebhook().then(() => true)).then((ok) => ok && (setSecret(null), setWebhook(false), toast("Webhook deleted."))) },
                ])
              }
            />
          </>
        ) : (
          <Button label="Create webhook" icon="plus" onPress={makeWebhook} />
        )}
      </View>
    </ScrollView>
  );
}

const st = StyleSheet.create({ block: { paddingHorizontal: GUTTER, gap: 10, paddingBottom: 8 } });
