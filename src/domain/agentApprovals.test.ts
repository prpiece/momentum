import { describe, expect, it } from "vitest";
import { answer, APPROVAL_MS, ask, askMessage, askStep, requestKey, waiting, type Approval } from "./agentApprovals";

const req = (key = requestKey("g", { op: "delete", id: "t1" }), id = "a1") => ({ id, key, grantId: "g", name: "Claude", summary: "Delete “Old”" });

describe("approvals", () => {
  it("keys the exact request, whatever the key order, and per grant", () => {
    expect(requestKey("g", { op: "delete", id: "t1" })).toBe(requestKey("g", { id: "t1", op: "delete" }));
    expect(requestKey("g", { op: "delete", id: "t1" })).not.toBe(requestKey("g", { op: "delete", id: "t2" }));
    expect(requestKey("g", { op: "delete", id: "t1" })).not.toBe(requestKey("h", { op: "delete", id: "t1" }));
    expect(requestKey("g", { op: "x", a: undefined })).toBe(requestKey("g", { op: "x" }));
  });

  it("decision → pending → approve → the retry runs once", () => {
    let r = ask([], req(), 0);
    expect(r.step).toBe("pending");
    expect(waiting(r.book, 0)).toHaveLength(1);
    // Asking again while waiting doesn't file a second prompt.
    r = ask(r.book, req(undefined, "a2"), 1000);
    expect(r).toMatchObject({ step: "pending", approval: { id: "a1" } });
    expect(r.book).toHaveLength(1);
    const book = answer(r.book, "a1", true, 2000);
    expect(waiting(book, 2000)).toHaveLength(0);
    r = ask(book, req(), 3000);
    expect(r.step).toBe("run");
    expect(r.book).toHaveLength(0);
    // Used up: the same call asks again.
    expect(ask(r.book, req(), 4000).step).toBe("pending");
  });

  it("an approval covers only its own request", () => {
    const book = answer(ask([], req(), 0).book, "a1", true, 0);
    const other = ask(book, req(requestKey("g", { op: "delete", id: "t2" }), "a2"), 10);
    expect(other.step).toBe("pending");
    expect(other.book).toHaveLength(2);
  });

  it("a decline is remembered for the same request", () => {
    const book = answer(ask([], req(), 0).book, "a1", false, 10);
    expect(ask(book, req(), 20).step).toBe("declined");
    expect(ask(book, req(), 20 + 100 * APPROVAL_MS).step).toBe("declined");
    expect(askMessage("declined", "Delete “Old”", "a1")).toMatch(/declined.*Don't retry/);
  });

  it("expires: unanswered, or approved and never retried, after ten minutes", () => {
    const pending = ask([], req(), 0).book;
    expect(waiting(pending, APPROVAL_MS - 1)).toHaveLength(1);
    expect(waiting(pending, APPROVAL_MS)).toHaveLength(0);
    // Too late to approve, and a retry files a fresh prompt.
    expect(answer(pending, "a1", true, APPROVAL_MS)[0].status).toBe("pending");
    expect(ask(pending, req(undefined, "a2"), APPROVAL_MS)).toMatchObject({ step: "pending", approval: { id: "a2" } });
    const approved = answer(pending, "a1", true, 5000);
    expect(ask(approved, req(), 5000 + APPROVAL_MS - 1).step).toBe("run");
    expect(ask(approved, req(undefined, "a3"), 5000 + APPROVAL_MS).approval.id).toBe("a3");
  });

  it("steps from what's on file (the server follows the same rule)", () => {
    const on = (status: Approval["status"], until = 100) => ({ status, until });
    expect(askStep(undefined, 0)).toBe("new");
    expect(askStep(on("pending"), 50)).toBe("pending");
    expect(askStep(on("approved"), 50)).toBe("run");
    expect(askStep(on("approved"), 100)).toBe("new");
    expect(askStep(on("declined"), 1e9)).toBe("declined");
    expect(askMessage("pending", "Delete “Old”", "a1")).toBe("Waiting for approval in Momentum: Delete “Old”. Ask the user to approve it, then retry the same call (approval a1).");
  });
});
