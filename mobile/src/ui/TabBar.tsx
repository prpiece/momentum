import type { BottomTabBarProps } from "expo-router/tabs";
import { Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useColors } from "@/theme";
import { FocusBar } from "./FocusBar";
import { Icon, Text, type IconName } from "./kit";
import { openQuickAdd } from "./QuickAdd";

const TABS: Record<string, { icon: IconName }> = {
  index: { icon: "sun" },
  calendar: { icon: "calendar" },
  browse: { icon: "list" },
  more: { icon: "more-horizontal" },
};

/** Today · Calendar · + · Courses or Lists · More (D254, D385). The + isn't a route: it opens quick add from any tab. */
export function TabBar({ state, descriptors, navigateToTab }: BottomTabBarProps) {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const item = (name: string) => {
    const index = state.routes.findIndex((r) => r.name === name);
    const route = state.routes[index];
    const tab = TABS[name];
    if (!route || !tab) return null;
    const title = descriptors[route.key].options.title ?? name;
    const on = state.index === index;
    return (
      <Pressable
        key={route.key}
        onPress={() => !on && navigateToTab(route.key)}
        accessibilityRole="tab"
        accessibilityState={{ selected: on }}
        accessibilityLabel={title}
        style={s.tab}
      >
        <Icon name={tab.icon} size={20} color={on ? c.fg : c.muted} />
        <Text variant="tab" style={{ color: on ? c.fg : c.muted, fontWeight: on ? "600" : "500" }}>
          {title}
        </Text>
      </Pressable>
    );
  };
  return (
    <View>
      <FocusBar />
      <View style={[s.bar, { backgroundColor: c.bg, borderColor: c.border, paddingBottom: insets.bottom }]} accessibilityRole="tablist">
        {item("index")}
        {item("calendar")}
        <View style={s.tab}>
          <Pressable onPress={openQuickAdd} accessibilityRole="button" accessibilityLabel="Add task" style={({ pressed }) => [s.fab, { backgroundColor: c.fg }, pressed && { opacity: 0.9, transform: [{ scale: 0.96 }] }]}>
            <Icon name="plus" size={22} color={c.bg} />
          </Pressable>
        </View>
        {item("browse")}
        {item("more")}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  bar: { flexDirection: "row", borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 6 },
  tab: { flex: 1, alignItems: "center", justifyContent: "center", gap: 3, minHeight: 52 },
  fab: { width: 46, height: 46, borderRadius: 15, alignItems: "center", justifyContent: "center" },
});
