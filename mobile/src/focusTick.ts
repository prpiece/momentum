import { remainingMs } from "@core/domain/focus";
import { skipPhase, useFocus } from "@core/stores/focus";
import { useSettings } from "@core/stores/settings";
import { checkJoinedFocus } from "./social/focusTogether";

/**
 * Mobile focus tick: advances Pomodoro phases and stops expired joined sessions without
 * desktop's 2-minute away-pause (on a phone, locking the screen suspends JS timers while
 * elapsed time keeps running from timestamps).
 */
export function tickMobileFocus() {
  checkJoinedFocus();
  const t = useFocus.getState().timer;
  if (t.status !== "running" || t.mode !== "pomodoro") return;
  if ((remainingMs(t, Date.now(), useSettings.getState().settings.pomodoro) ?? 1) > 0) return;
  skipPhase();
}
