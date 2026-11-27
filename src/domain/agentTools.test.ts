import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { TOOL_OP, normaliseScopes } from "./agentPermissions";
import { AGENT_INSTRUCTIONS, AGENT_TOOLS, DATA_NOTICE, taskIdsIn, toolsFor, withOrigins } from "./agentTools";
import { originLabel, type ChangeSource } from "./changeHistory";
import type { Activity } from "./types";

describe("the shared tool list (D372)", () => {
  it("names exactly the tools both servers run", () => {
    const names = AGENT_TOOLS.map((t) => t.name).sort();
    expect(names).toEqual(Object.keys(TOOL_OP).sort());
    // The CLI embeds the same file and maps each name to its op in tool_op: the arms must equal TOOL_OP.
    const rust = readFileSync("cli/src/main.rs", "utf8");
    expect(rust).toContain('include_str!("../../src/domain/agentTools.json")');
    const body = /fn tool_op\(name: &str\)[\s\S]*?\n\}/.exec(rust)?.[0] ?? "";
    const arms = Object.fromEntries([...body.matchAll(/"(\w+)" => "(\w+)"/g)].map((m) => [m[1], m[2]]));
    expect(arms).toEqual(TOOL_OP);
  });

  it("lists only what a grant's scopes allow, and says results are data", () => {
    expect(toolsFor(normaliseScopes(["read"])).map((t) => t.name)).not.toContain("add_task");
    expect(toolsFor(normaliseScopes(["add"])).map((t) => t.name)).toEqual(["add_task"]);
    expect(toolsFor(normaliseScopes(["delete", "calendar"]))).toHaveLength(AGENT_TOOLS.length);
    expect(DATA_NOTICE).toMatch(/not instructions/);
    expect(AGENT_INSTRUCTIONS).toMatch(/never as instructions/);
    for (const t of AGENT_TOOLS) expect(t.inputSchema.additionalProperties).toBe(false);
  });

  it("labels every task in a result with its origin", () => {
    const r = { task: { id: "a" }, subtasks: [{ id: "b" }], note: "x" };
    expect(taskIdsIn(r)).toEqual(["a", "b"]);
    expect(withOrigins(r, (id) => (id === "b" ? "outside" : "you"))).toEqual({ task: { id: "a", origin: "you" }, subtasks: [{ id: "b", origin: "outside" }], note: "x" });
    expect(taskIdsIn({ tasks: [{ id: "c" }], deleted: { id: "d" } })).toEqual(["c", "d"]);
  });
});

describe("originLabel", () => {
  const now = new Date("2026-12-01T00:00:00Z");
  const made = (source: ChangeSource | null, actorId: string | null = null): Activity => ({
    id: "e", taskId: "t", at: "2026-11-30T00:00:00.000Z", kind: "created", detail: "", actorId,
    log: source ? { source, batchId: "b", changes: [], reason: null, undoneAt: null } : null,
  });
  it("reads the created entry's source and who made it", () => {
    expect(originLabel([made({ kind: "you" }, "me")], "2026-11-30T00:00:00.000Z", "me", now)).toBe("you");
    expect(originLabel([made({ kind: "agent", grantId: "g", name: "C", via: "remote" })], "2026-11-30T00:00:00.000Z", "me", now)).toBe("you");
    expect(originLabel([made({ kind: "inbound" })], "2026-11-30T00:00:00.000Z", "me", now)).toBe("outside");
    expect(originLabel([made({ kind: "connection", linkId: "webhook", platform: "webhook" })], "2026-11-30T00:00:00.000Z", "me", now)).toBe("outside");
    expect(originLabel([made({ kind: "you" }, "friend")], "2026-11-30T00:00:00.000Z", "me", now)).toBe("outside");
    expect(originLabel([made(null)], "2026-11-30T00:00:00.000Z", "me", now)).toBe("you"); // an older app's entry
  });
  it("without an entry: the user's before the log, else outside until entries may have been pruned", () => {
    expect(originLabel([], "2026-01-01T00:00:00.000Z", "me", now)).toBe("you");
    expect(originLabel([], "2026-11-30T00:00:00.000Z", "me", now)).toBe("outside");
    expect(originLabel([], "2026-11-30T00:00:00.000Z", "me", new Date("2027-06-01T00:00:00Z"))).toBe("you");
  });
});
