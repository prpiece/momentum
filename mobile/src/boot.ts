/*
 * Plugs the phone's pieces into the shared core (PLAN D229) and loads the stores. Desktop does the
 * same in src/main.tsx with Tauri's SQL plugin, the OS keychain and Sonner.
 */
import { startWidgets } from "./widgets/start";
import { getRandomValues, randomUUID } from "expo-crypto";
import { addNetworkStateListener, getNetworkStateAsync } from "expo-network";
import * as SecureStore from "expo-secure-store";
import { Alert, AppState, Platform } from "react-native";
import { deleteDatabaseAsync } from "expo-sqlite";
import { onWriteError, setDriver, transact } from "@core/db/client";
import { setDeviceStore, setSnapshot, setSyncHost, startSync, state, useSync } from "@core/lib/sync/engine";
import { setSignInStore } from "@core/lib/sync/signInMemory";
import { configureSync, supabase } from "@core/lib/sync/supabase";
import { setDateOrder } from "@core/domain/dates";
import { hydrate } from "@core/stores/data";
import { hydrateFocus } from "@core/stores/focus";
import { hydrateHabits } from "@core/stores/habits";
import { hydratePlan, startAutoReplan } from "@core/stores/plan";
import { hydrateSubscriptions } from "@core/stores/subscriptions";
import { useSettings } from "@core/stores/settings";
import { router } from "expo-router";
import { setScopeAsker } from "@core/stores/ask";
import { setTaskOpener } from "@core/stores/quickAddSubmit";
import { setNudgeHandler, startSocial } from "@core/stores/social";
import { setToast } from "@core/stores/toast";
import { configureAnalytics } from "@core/stores/analytics";
import * as Notifications from "expo-notifications";
import { startFocusPublishing } from "./social/focusTogether";
import { showToast } from "./ui/Toast";
import { databasePath, openDatabase } from "./db/sqlite";

// Hermes may lack Web Crypto: the stores use randomUUID for every new id, Supabase's sign-in getRandomValues.
const g = globalThis as { crypto?: { randomUUID?: () => string; getRandomValues?: typeof getRandomValues } };
g.crypto ??= {};
g.crypto.randomUUID ??= randomUUID;
g.crypto.getRandomValues ??= getRandomValues;

setToast(showToast);
onWriteError(() => showToast("Couldn't save a change. It will be lost if you close the app."));
setTaskOpener((id) => router.push({ pathname: "/task/[id]", params: { id, key: "" } }));
// "Which occurrences?" for recurring tasks and events, as a native alert.
setScopeAsker(
  (verb) =>
    new Promise((resolve) =>
      Alert.alert(verb === "edit" ? "Change which occurrences?" : "Delete which occurrences?", undefined, [
        { text: "Only this one", onPress: () => resolve("this") },
        { text: "This and following", onPress: () => resolve("following") },
        { text: "All", onPress: () => resolve("all") },
        // Android shows at most three buttons: there, tapping outside cancels.
        ...(Platform.OS === "ios" ? [{ text: "Cancel", style: "cancel" as const, onPress: () => resolve(null) }] : []),
      ], { cancelable: true, onDismiss: () => resolve(null) }),
    ),
);

// Accessible after first unlock (so background sync works while locked) and bound to this device (SYNC-06).
const SECURE: SecureStore.SecureStoreOptions = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY };
const SNAPSHOTS = "snapshots";

setDriver(openDatabase);
setSnapshot(async (reason) => {
  const dir = databasePath().replace(/[^/\\]+$/, "");
  const name = `momentum.db.${reason}-${Date.now()}.db`;
  await transact((d) => d.execute("VACUUM INTO $1", [`${dir}${name}`]));
  try {
    const raw = await SecureStore.getItemAsync(SNAPSHOTS, SECURE);
    const list: string[] = raw ? (JSON.parse(raw) as string[]) : [];
    list.push(name);
    while (list.length > 3) {
      const old = list.shift()!;
      await deleteDatabaseAsync(old, dir).catch(() => undefined);
    }
    await SecureStore.setItemAsync(SNAPSHOTS, JSON.stringify(list), SECURE);
  } catch {
    // Best-effort pruning; the snapshot itself already succeeded.
  }
});

// Usage counts never come from dev builds (D400).
if (!__DEV__) configureAnalytics(process.env.EXPO_PUBLIC_POSTHOG_KEY, Platform.OS === "ios" ? "ios" : "android");

// The refresh token lives in the Keychain / Android Keystore; the session stays in memory (D226).
const TOKEN = "refresh_token";
configureSync(process.env.EXPO_PUBLIC_SUPABASE_URL, process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
  get: () => SecureStore.getItemAsync(TOKEN, SECURE),
  set: (value) => SecureStore.setItemAsync(TOKEN, value, SECURE),
  delete: () => SecureStore.deleteItemAsync(TOKEN, SECURE),
});

// A pending sign-in (email, code-sent time) and the consent given on this phone, device-private like the token.
const SIGN_IN = "sign_in";
setSignInStore({
  get: () => SecureStore.getItemAsync(SIGN_IN, SECURE),
  set: (value) => SecureStore.setItemAsync(SIGN_IN, value, SECURE),
  delete: () => SecureStore.deleteItemAsync(SIGN_IN, SECURE),
});

// The device id also lives in the Keychain / Keystore, so a database copied to another phone is caught (SYNC-06).
setDeviceStore({
  get: () => SecureStore.getItemAsync("device_id", SECURE),
  set: (id) => SecureStore.setItemAsync("device_id", id, SECURE),
});

// A suspended app runs no timers: refresh tokens only while in front, and sync on coming back
// (and when the network returns). Pending changes push on the next run.
let online = true;
void getNetworkStateAsync().then((n) => (online = n.isConnected !== false));
setSyncHost({
  platform: Platform.OS === "ios" ? "iOS" : "Android",
  online: () => online,
  watch: (sync) => {
    const net = addNetworkStateListener((n) => {
      const was = online;
      online = n.isConnected !== false;
      if (online && !was) sync();
    });
    const app = AppState.addEventListener("change", (s) => {
      if (s === "active") {
        void supabase.auth.startAutoRefresh();
        sync();
      } else void supabase.auth.stopAutoRefresh();
    });
    return () => {
      net.remove();
      app.remove();
    };
  },
});

// Check-in buddies' nudges (v1.4) arrive over Realtime while the app is open: show them as a local notification.
setNudgeHandler((from, habit) =>
  void Notifications.scheduleNotificationAsync({ content: { title: "Momentum", body: `${from ? `@${from.handle}` : "A friend"} nudged you about ${habit ? `"${habit}"` : "your habit"}` }, trigger: null }),
);

// "3/4" reads the way the synced date format says, now and whenever it changes (the desktop does this in applySettings).
const applyDateOrder = (f: string) => setDateOrder(f === "dmy" || f === "mdy" || f === "iso" ? f : "system", Intl.DateTimeFormat().resolvedOptions().locale);
useSettings.subscribe((st, prev) => st.settings.dateFormat !== prev.settings.dateFormat && applyDateOrder(st.settings.dateFormat));

/** Headless core hydration: safe for background tasks (no Realtime sockets, intervals, or AppState watchers). */
export const ready = Promise.all([
  useSettings.getState().hydrate(),
  hydrate(),
  hydrateHabits(),
  hydrateFocus(),
  hydratePlan(),
  hydrateSubscriptions(),
]).then(async () => {
  applyDateOrder(useSettings.getState().settings.dateFormat);
  if (!useSync.getState().account) {
    const account = await state("account");
    if (account) useSync.setState({ account });
  }
});

let foreground: Promise<void> | null = null;
/** Starts foreground-only listeners (widgets, auto-replan, social Realtime, sync watchers). Call from the root layout. */
export function startForeground(): Promise<void> {
  if (foreground) return foreground;
  foreground = ready.then(() => {
    startFocusPublishing();
    startWidgets();
    startAutoReplan();
    startSocial(); // follows the signed-in account that startSync restores
    return startSync();
  });
  return foreground;
}
