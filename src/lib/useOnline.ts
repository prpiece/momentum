import { useSyncExternalStore } from "react";

const watch = (cb: () => void) => {
  window.addEventListener("online", cb);
  window.addEventListener("offline", cb);
  return () => {
    window.removeEventListener("online", cb);
    window.removeEventListener("offline", cb);
  };
};
/** Whether the browser reports a network connection. */
export const useOnline = () => useSyncExternalStore(watch, () => navigator.onLine);
