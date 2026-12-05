import { useEffect, useState } from "react";
import { resendWaitSeconds } from "../domain/sync";

/** Seconds until "Send a new code" is allowed again, counting down once a second after `sentAt` (D381). */
export function useResendWait(sentAt: number | null): number {
  const [now, setNow] = useState(Date.now);
  const left = resendWaitSeconds(sentAt, now);
  useEffect(() => {
    if (sentAt === null) return;
    const cur = Date.now();
    setNow(cur);
    if (resendWaitSeconds(sentAt, cur) <= 0) return;
    const t = setInterval(() => {
      const next = Date.now();
      setNow(next);
      if (resendWaitSeconds(sentAt, next) <= 0) clearInterval(t);
    }, 1000);
    return () => clearInterval(t);
  }, [sentAt]);
  return left;
}
