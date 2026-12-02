import { useCallback, useEffect, useState } from "react";
import { Alert, ScrollView, Share, StyleSheet, View } from "react-native";
import { accessLabel, levelOf, LEVELS, withLevel, withToggle, type AgentGrant } from "@core/domain/agentPermissions";
import { useSync } from "@core/lib/sync/engine";
import * as api from "@core/lib/sync/social";
import { toast } from "@core/stores/toast";
import { GUTTER, useColors } from "@/theme";
import { Button, Label, LoadState, NavRow, Text } from "@/ui/kit";
import { choose } from "@/ui/Sheet";
import { run } from "@/social/actions";

/** The access choices on a sheet (D379): the presets that aren't current, then the Calendar and Delete toggles. */
const accessChoices = (a: api.Access, kind: AgentGrant["kind"]) => [
  ...LEVELS.filter((l) => l.value !== levelOf(a.scopes)).map((l) => ({ value: { scopes: withLevel(a.scopes, l.value, kind), confirmDelete: a.confirmDelete }, label: l.label, icon: "lock" as const })),
  { value: { scopes: withToggle(a.scopes, "calendar", !a.scopes.includes("calendar")), confirmDelete: a.confirmDelete }, label: a.scopes.includes("calendar") ? "Stop seeing the calendar" : "Allow seeing the calendar", icon: "calendar" as const },
  { value: { scopes: withToggle(a.scopes, "delete", !a.scopes.includes("delete")), confirmDelete: a.confirmDelete }, label: a.scopes.includes("delete") ? "Stop deleting" : "Allow deleting (asks first)", icon: "trash" as const },
];

/** Settings → Connections (v1.4, D263): agents and the webhook. */
export default function Connections() {
  const c = useColors();
  const account = useSync((s) => s.account);
  const [webhook, setWebhook] = useState<boolean | null>(null);
  const [secret, setSecret] = useState<string | null>(null);
  const [access, setAccess] = useState<api.Access | null>(null);
  const [agents, setAgents] = useState<api.RemoteAgent[]>([]);
  const [loaded, setLoaded] = useState<"loading" | "ok" | "error">("loading");

  const reload = useCallback(async () => {
    const [has, perm, mine] = await Promise.all([run(api.hasWebhook), run(api.webhookAccess), run(api.myAgents)]);
    setLoaded((l) => (mine ? "ok" : l === "ok" ? l : "error"));
    if (mine) setAgents(mine);
    if (perm !== undefined) setAccess(perm);
    if (has !== undefined) setWebhook(has);
  }, []);
  useEffect(() => void (account && reload()), [account, reload]);

  if (!account)
    return (
      <View style={{ padding: GUTTER }}>
        <Text variant="secondary" style={{ color: c.fg2 }}>
          Sign in under Account to connect an agent. Agents on a computer are set up in the desktop app.
        </Text>
      </View>
    );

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
  const makeWebhook = async () => {
    if (webhook && !(await new Promise<boolean>((ok) => Alert.alert("Regenerate the webhook?", "The old secret stops working.", [{ text: "Cancel", style: "cancel", onPress: () => ok(false) }, { text: "Regenerate", style: "destructive", onPress: () => ok(true) }], { onDismiss: () => ok(false) })))) return;
    const s = await run(api.createWebhook);
    if (s) {
      setSecret(s);
      setWebhook(true);
    }
  };

  if (loaded !== "ok") return <LoadState error={loaded === "error"} onRetry={() => (setLoaded("loading"), void reload())} />;

  return (
    <ScrollView contentContainerStyle={{ paddingBottom: 32 }}>
      <Label inset>Agents</Label>
      {agents.map((x) => (
        <NavRow key={x.id} icon="cpu" title={x.name} sub={`${accessLabel(x.scopes)} · ${x.lastUsedAt ? `Last used ${new Date(x.lastUsedAt).toLocaleDateString()}` : "Not used yet"}`} chevron="more-horizontal" onPress={() => void agent(x)} />
      ))}
      {agents.length ? null : (
        <Text variant="meta" style={{ color: c.muted, paddingHorizontal: GUTTER }}>
          No agents signed in to your account.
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
