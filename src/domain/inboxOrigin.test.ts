import { describe, expect, it } from "vitest";
import type { ChangeSource } from "./changeHistory";
import { originLines, originSummary, originText } from "./inboxOrigin";
import type { Activity } from "./types";

const created = (taskId: string, source: ChangeSource | null): Activity => ({
  id: `a-${taskId}`, taskId, at: "2026-12-01T10:00:00.000Z", kind: "created", detail: "", actorId: null,
  log: source && { source, batchId: "b", changes: [], reason: null, undoneAt: null },
});

describe("inbox origin", () => {
  it("names chat connections and agents, nothing for the user's own", () => {
    expect(originText({ kind: "connection", linkId: "l", platform: "discord" })).toBe("From Discord");
    expect(originText({ kind: "agent", grantId: "g", name: "Claude", via: "local" })).toBe("From an agent");
    expect(originText({ kind: "you" })).toBeNull();
  });
  it("says nothing for a task whose created entry is missing or unlogged", () => {
    const lines = originLines([created("a", { kind: "connection", linkId: "l", platform: "slack" }), created("b", null), created("c", { kind: "you" })]);
    expect(lines).toEqual({ a: "From Slack" });
  });
  it("sums up the sources of the open tasks", () => {
    const lines = { a: "From Discord", b: "From Discord", c: "From an agent" };
    expect(originSummary(lines, ["a", "b", "c", "d"])).toBe("2 from Discord, 1 from an agent");
    expect(originSummary(lines, ["d"])).toBeNull();
  });
});
