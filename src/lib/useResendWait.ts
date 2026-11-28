import { useEffect, useState } from "react";
import { resendWaitSeconds } from "../domain/sync";

/** Seconds until "Send a new code" is allowed again, counting down once a second after `sentAt` (D381). */
export function useResendWait(sentAt: number | null): number {
  const [now, setNow] = useState(Date.now);
  const left = resendWaitSeconds(sentAt, now);
  useEffect(() => {
    if (sentAt === null) return;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [sentAt]);
  return left;
}
