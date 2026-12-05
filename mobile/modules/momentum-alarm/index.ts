import { requireNativeModule } from "expo";
import { Platform } from "react-native";

export type Alarm = { id: string; at: number; title: string; body: string; url: string };

type Native = {
  canUseFullScreenIntent(): boolean;
  canScheduleExactAlarms(): boolean;
  openFullScreenIntentSettings(): void;
  setAlarms(alarms: Alarm[]): boolean;
};

/** Android only: iOS gets time-sensitive notifications instead, so there is nothing to call. */
const native = Platform.OS === "android" ? requireNativeModule<Native>("MomentumAlarm") : null;

export const alarmsSupported = native !== null;
/** Below Android 14 the manifest permission is enough; on 14+ the user grants it in settings. */
export const canUseFullScreenIntent = () => native?.canUseFullScreenIntent() ?? false;
/** Android 12+ (API 31+) requires SCHEDULE_EXACT_ALARM for setAlarmClock; returns false when denied. */
export const canScheduleExactAlarms = () => native?.canScheduleExactAlarms() ?? false;
export const openFullScreenIntentSettings = () => native?.openFullScreenIntentSettings();
/** Replaces every previously set alarm with these. Returns false if exact alarms were denied or any alarm failed to arm. */
export const setAlarms = (alarms: Alarm[]) => native?.setAlarms(alarms) ?? false;
