import { Tabs } from "expo-router";
import { vocab } from "@core/domain/weekFill";
import { useSettings } from "@core/stores/settings";
import { useColors } from "@/theme";
import { TabBar } from "@/ui/TabBar";

/** Today · Calendar · + · Courses or Lists · More (D254, D385). Habits stays a route, opened from More. Each screen draws its own header. */
export default function TabsLayout() {
  const c = useColors();
  const lists = vocab(useSettings((s) => s.settings.weekFill)).lists;
  return (
    <Tabs backBehavior="history" tabBar={(props) => <TabBar {...props} />} screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: c.surface } }}>
      <Tabs.Screen name="index" options={{ title: "Today" }} />
      <Tabs.Screen name="calendar" options={{ title: "Calendar" }} />
      <Tabs.Screen name="browse" options={{ title: lists }} />
      <Tabs.Screen name="more" options={{ title: "More" }} />
      <Tabs.Screen name="habits" options={{ title: "Habits", href: null }} />
    </Tabs>
  );
}
