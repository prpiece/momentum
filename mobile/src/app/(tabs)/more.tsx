import { router } from "expo-router";
import { ScrollView, View } from "react-native";
import { statusText } from "@core/lib/sync/account";
import { useSync } from "@core/lib/sync/engine";
import { requestCount, useSocial } from "@core/stores/social";
import { GUTTER, useColors } from "@/theme";
import { NavRow, PageHeader } from "@/ui/kit";
import { useQuickAddContext } from "@/ui/QuickAdd";

/** More: everything that isn't one of the three main tabs (Habits, Focus, Friends, Activity, Settings, the account). */
export default function More() {
  const c = useColors();
  const account = useSync((s) => s.account);
  const status = useSync((s) => s.status);
  const requests = useSocial(requestCount);
  useQuickAddContext({});
  return (
    <ScrollView contentContainerStyle={{ paddingBottom: 24 }}>
      <PageHeader title="More" />
      <NavRow icon="target" title="Habits" onPress={() => router.push("/habits")} />
      <NavRow icon="clock" title="Focus" onPress={() => router.push("/focus")} />
      <NavRow icon="users" title="Friends" detail={requests ? `${requests} new` : undefined} onPress={() => router.push("/friends")} />
      <NavRow icon="rotate-ccw" title="Activity" onPress={() => router.push("/activity" as "/friends") /* typed routes regenerate on the next expo start */} />
      <View style={{ height: 1, backgroundColor: c.border, marginHorizontal: GUTTER, marginVertical: 12 }} />
      <NavRow icon="settings" title="Settings" onPress={() => router.push("/settings")} />
      <NavRow icon="gift" title="What's new" onPress={() => router.push("/whats-new")} />
      <NavRow icon="alert-circle" title="Report a problem" onPress={() => router.push("/report")} />
      <NavRow icon={account ? "user-check" : "user"} title={account ? "Account" : "Sign in to sync"} sub={account ? statusText(status) : "Optional. Share tasks with your computer."} onPress={() => router.push("/account")} />
    </ScrollView>
  );
}
