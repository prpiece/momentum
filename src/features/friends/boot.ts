import { showNotice } from "../../lib/os";
import { setNudgeHandler, startSocial } from "../../stores/social";
import { watchFocus } from "./focusSession";
import { watchProgress } from "./progress";

/** Main window only: follows sign-in for friends, shows nudges as notifications, publishes focus sessions and shared progress. */
export function startFriends() {
  setNudgeHandler((from, habit) => showNotice("Momentum", `${from ? `@${from.handle}` : "A friend"} nudged you about ${habit ? `"${habit}"` : "your habit"}`));
  startSocial();
  watchFocus();
  watchProgress();
}
