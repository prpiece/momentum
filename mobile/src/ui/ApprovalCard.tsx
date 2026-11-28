import { StyleSheet, View } from "react-native";
import { answerRemoteApproval, useSocial } from "@core/stores/social";
import { run } from "@/social/actions";
import { useColors } from "@/theme";
import { Button, Card, Text } from "./kit";

/**
 * A remote agent's or a chat's request waiting for approval (D379), oldest first. The server pings this phone through
 * social_pings when one arrives; approving lets the agent run that exact request once, within ten minutes.
 */
export function ApprovalCard() {
  const c = useColors();
  const approvals = useSocial((s) => s.approvals);
  const a = approvals.find((x) => Date.parse(x.expiresAt) > Date.now());
  if (!a) return null;
  const answer = (ok: boolean) => void run(() => answerRemoteApproval(a.id, ok));
  return (
    <Card style={st.card}>
      <View accessibilityRole="alert" style={{ gap: 4 }}>
        <Text variant="meta" style={{ color: c.muted }}>{`${a.name} asks to`}</Text>
        <Text style={{ color: c.fg, fontWeight: "600" }}>{a.summary}</Text>
        <Text variant="meta" style={{ color: c.muted }}>
          Approve to let it run this once. It has to try again within ten minutes.
        </Text>
      </View>
      <View style={st.row}>
        <Button label="Decline" kind="outline" onPress={() => answer(false)} style={{ flex: 1 }} />
        <Button label="Approve" onPress={() => answer(true)} style={{ flex: 1 }} />
      </View>
    </Card>
  );
}

const st = StyleSheet.create({
  card: { marginTop: 12, padding: 14, gap: 12 },
  row: { flexDirection: "row", gap: 10 },
});
