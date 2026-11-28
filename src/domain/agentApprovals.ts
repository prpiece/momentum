/*
 * Approvals for agent requests that ask first (D379, spec `agent-permissions` "Approvals"). Pure: the main window
 * keeps local approvals in memory with these rules, and the server's `agent_ask` (migration 20261128030000)
 * follows the same steps for remote agents and chats.
 */

/** An approval, and the run it allows, lasts this long. */
export const APPROVAL_MS = 10 * 60_000;

export type ApprovalStatus = "pending" | "approved" | "declined";
export type Approval = {
  id: string;
  /** The grant and the exact parsed request: an altered call is another request. */
  key: string;
  grantId: string;
  /** The connection's name, for the prompt. */
  name: string;
  summary: string;
  status: ApprovalStatus;
  /** Pending: until it expires unanswered. Approved: until the retry must come. Declined: kept (until restart). */
  until: number;
};

/** JSON with sorted keys, so the same request always gives the same key. */
function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`).join(",")}}`;
  }
  return JSON.stringify(v) ?? "null";
}
export const requestKey = (grantId: string, request: unknown) => `${grantId}\n${canonical(request)}`;

/** What an asking request does with the approval already on file for it. */
export type AskStep = "run" | "declined" | "pending" | "new";
export function askStep(found: Pick<Approval, "status" | "until"> | undefined, now: number): AskStep {
  if (!found) return "new";
  if (found.status === "declined") return "declined";
  if (now >= found.until) return "new";
  return found.status === "approved" ? "run" : "pending";
}

/**
 * One asking request against the book. `run` uses the approval up (single use); `new` files a pending one.
 * Expired approvals are dropped on the way.
 */
export function ask(book: readonly Approval[], req: Omit<Approval, "status" | "until">, now: number): { step: Exclude<AskStep, "new">; approval: Approval; book: Approval[] } {
  const kept = book.filter((a) => a.status === "declined" || now < a.until);
  const found = kept.find((a) => a.key === req.key);
  const step = askStep(found, now);
  if (step === "new" || !found) {
    const approval: Approval = { ...req, status: "pending", until: now + APPROVAL_MS };
    return { step: "pending", approval, book: [...kept.filter((a) => a.key !== req.key), approval] };
  }
  return { step, approval: found, book: step === "run" ? kept.filter((a) => a !== found) : kept };
}

/** The user's answer. Approving gives the agent ten minutes to retry; a decline is remembered for that request. */
export function answer(book: readonly Approval[], id: string, approve: boolean, now: number): Approval[] {
  return book.map((a) => (a.id === id && a.status === "pending" && now < a.until ? { ...a, status: approve ? "approved" : "declined", until: approve ? now + APPROVAL_MS : a.until } : a));
}

/** What the prompt shows: unanswered and not expired, oldest first. */
export const waiting = (book: readonly Approval[], now: number) => book.filter((a) => a.status === "pending" && now < a.until);

/** The agent's answer while it waits, or once declined. */
export const askMessage = (step: "pending" | "declined", summary: string, id: string) =>
  step === "pending"
    ? `Waiting for approval in Momentum: ${summary}. Ask the user to approve it, then retry the same call (approval ${id}).`
    : `The user declined this in Momentum: ${summary}. Don't retry it.`;
