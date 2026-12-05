import { formatTime } from "../../domain/dates";
import { showNotice } from "../../lib/os";
import { useSettings } from "../../stores/settings";
import { setFriendFocusHandler, setNudgeHandler, startSocial } from "../../stores/social";
import { toast } from "../../stores/toast";
import { joinFocus, watchFocus } from "./focusSession";
import { watchProgress } from "./progress";

type ChatIncomingDetail = {
  listId: string;
  listName: string;
  senderId: string;
  senderName: string;
  body: string;
  mentioned: boolean;
};

let chatListening = false;

function handleChatIncoming(e: Event) {
  const detail = (e as CustomEvent<ChatIncomingDetail>).detail;
  if (!detail) return;
  const { listId, listName, senderId, senderName, body, mentioned } = detail;
  const notify = useSettings.getState().settings.notify;
  if (!notify.enabled || notify.chatMessages === "off") return;
  if (notify.chatMessages === "mentions" && !mentioned) return;
  if (notify.mutedLists.includes(listId)) return;
  if (notify.chatAllowedFrom.length > 0 && !notify.chatAllowedFrom.includes(senderId)) return;
  if (notify.socialOnlyWhenAway && typeof document !== "undefined" && document.hasFocus()) return;
  const title = mentioned ? `${senderName} mentioned you in ${listName}` : `${senderName} in ${listName}`;
  showNotice(title, body.slice(0, 140));
}

/** Main window only: follows sign-in for friends, shows nudges/focus/chat notifications, publishes focus sessions and shared progress. */
export function startFriends() {
  setNudgeHandler((from, habit) => showNotice("Momentum", `${from ? `@${from.handle}` : "A friend"} nudged you about ${habit ? `"${habit}"` : "your habit"}`));
  setFriendFocusHandler((friend, endsAt) => {
    const { notify, timeFormat } = useSettings.getState().settings;
    if (!notify.enabled || notify.friendFocus === "off") return;
    if (notify.friendFocus === "selected" && !notify.friendFocusIds.includes(friend.id)) return;
    const focused = typeof document !== "undefined" && document.hasFocus();
    if (notify.socialOnlyWhenAway && focused) return;
    const name = friend.displayName || `@${friend.handle}`;
    const time = formatTime(new Date(endsAt), timeFormat);
    const body = `${name} started focusing until ${time}`;
    showNotice("Focus session", body);
    if (!notify.socialOnlyWhenAway && focused) {
      toast(body, { label: "Join", run: () => joinFocus(endsAt) });
    }
  });
  if (!chatListening && typeof window !== "undefined") {
    chatListening = true;
    window.addEventListener("momentum:chat-incoming", handleChatIncoming);
  }
  startSocial();
  watchFocus();
  watchProgress();
}
