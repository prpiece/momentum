import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseRequest } from "./agentOps";
import { accessLabel, BULK_LIMIT, CHAT_COMMAND_SCOPE, CLI_GRANT, decide, levelOf, narrower, parseLocalGrants, withLevel, withToggle, gate, grantScopes, legacyScopes, normaliseScopes, OP_SCOPE, THIS_COMPUTER_CLI, TOOL_OP, toolOps, type AgentGrant, type AgentScope } from "./agentPermissions";

const grant = (scopes: AgentScope[], confirmDelete = true): AgentGrant => ({ id: "g", name: "Test", kind: "local", scopes: normaliseScopes(scopes), confirmDelete });
const READ = grant(["read"]);
const ADD = grant(["add"]);
const EDIT = grant(["write"]);
const DELETE = grant(["delete"]);

const req = (op: string, args: Record<string, unknown> = {}) => parseRequest(op, args);
const ID = "0b6c1f7e-1111-4222-8333-944455556666";

describe("scopes", () => {
  it("delete implies write, write implies add and read; add stands without read; calendar stands alone", () => {
    expect(normaliseScopes(["delete"])).toEqual(["read", "add", "write", "delete"]);
    expect(normaliseScopes(["write"])).toEqual(["read", "add", "write"]);
    expect(normaliseScopes(["add"])).toEqual(["add"]);
    expect(normaliseScopes(["calendar"])).toEqual(["calendar"]);
    expect(normaliseScopes(["calendar", "read", "read"])).toEqual(["read", "calendar"]);
  });
  it("drops anything that isn't a scope (a boundary: rows and files)", () => {
    expect(normaliseScopes(["read", "admin", 3, null])).toEqual(["read"]);
    expect(normaliseScopes("read")).toEqual([]);
  });
  it("maps the legacy add/full permission", () => {
    expect(legacyScopes("add")).toEqual(["add"]);
    expect(legacyScopes("full")).toEqual(["read", "add", "write", "delete"]);
    // A row with scopes wins; one without (older server) falls back to its permission.
    expect(grantScopes(["read"], "full")).toEqual(["read"]);
    expect(grantScopes(null, "full")).toEqual(legacyScopes("full"));
    expect(grantScopes(undefined, undefined)).toEqual(["add"]);
  });
  it("the existing CLI token keeps what it could do", () => {
    expect(THIS_COMPUTER_CLI).toMatchObject({ name: "This computer's CLI", kind: "local", confirmDelete: true });
    expect(THIS_COMPUTER_CLI.scopes).toEqual(["read", "add", "write", "calendar", "delete"]);
  });
});

describe("decide: each tool against each preset", () => {
  // Every MCP tool, with the lowest preset that allows it.
  const lowest: Record<string, AgentGrant> = {
    list_tasks: READ, search_tasks: READ, get_task: READ, list_trash: READ, list_habits: READ, list_lists: READ, list_tags: READ,
    focus_status: READ, list_plan_blocks: READ, list_doesnt_fit: READ,
    add_task: ADD,
    update_task: EDIT, complete_task: EDIT, reopen_task: EDIT, restore_task: EDIT, check_in_habit: EDIT,
    create_list: EDIT, update_list: EDIT, create_folder: EDIT, rename_folder: EDIT, update_tag: EDIT, create_habit: EDIT, update_habit: EDIT,
    log_habit: EDIT, start_focus: EDIT, stop_focus: EDIT, run_auto_plan: EDIT,
    delete_task: DELETE, delete_list: DELETE, delete_folder: DELETE, delete_tag: DELETE,
  };
  const order = [READ, ADD, EDIT, DELETE];
  // Which presets reach each lowest preset's tools: add-only reads nothing.
  const reach = new Map([[READ, [READ, EDIT, DELETE]], [ADD, [ADD, EDIT, DELETE]], [EDIT, [EDIT, DELETE]], [DELETE, [DELETE]]]);
  it("matches the MCP server's tools (cli/src/main.rs tool_op)", () => {
    const rust = readFileSync("cli/src/main.rs", "utf8").split("fn tool_op")[1].split("_ => return None")[0];
    expect(Object.fromEntries([...rust.matchAll(/"(\w+)" => "(\w+)"/g)].map((m) => [m[1], m[2]]))).toEqual(TOOL_OP);
  });
  it("covers every tool and every op", () => {
    expect(Object.keys(TOOL_OP).sort()).toEqual([...Object.keys(lowest), "list_events", "create_event", "update_event", "delete_event"].sort());
    expect(new Set(Object.values(TOOL_OP))).toEqual(new Set(Object.keys(OP_SCOPE).filter((o) => o !== "tools")));
  });
  for (const [tool, min] of Object.entries(lowest)) {
    it(`${tool} needs ${OP_SCOPE[TOOL_OP[tool]]}`, () => {
      for (const g of order) {
        const d = decide({ ...g, confirmDelete: false }, { op: TOOL_OP[tool] });
        const allowed = reach.get(min)?.includes(g);
        expect(d.kind, `${tool} with ${g.scopes.join(",")}`).toBe(allowed ? "allow" : "deny");
        if (d.kind === "deny") expect(d.missing).toBe(OP_SCOPE[TOOL_OP[tool]]);
      }
    });
  }
  it("an add-only grant reads nothing", () => {
    expect(decide(ADD, req("list"))).toEqual({ kind: "deny", missing: "read" });
  });
  it("removing an event needs the calendar and delete; other event writes only the calendar", () => {
    const cal = { ...DELETE, scopes: normaliseScopes(["calendar"]) };
    const del = { ...DELETE, scopes: normaliseScopes(["delete"]) };
    expect(decide(cal, { op: "createEvent" }).kind).toBe("allow");
    expect(decide(cal, { op: "deleteEvent" })).toEqual({ kind: "deny", missing: "delete" });
    expect(decide(del, { op: "deleteEvent" })).toEqual({ kind: "deny", missing: "calendar" });
    expect(decide({ ...DELETE, scopes: normaliseScopes(["calendar", "delete"]), confirmDelete: true }, { op: "deleteEvent" }, { touches: 1, title: "Dentist" })).toEqual({ kind: "ask", summary: "Delete “Dentist”" });
    expect(toolOps(normaliseScopes(["calendar"]))).not.toContain("deleteEvent");
  });
  it("deleting a list, folder or tag asks when deletes ask, and past the bulk limit whatever the setting", () => {
    for (const op of ["deleteList", "deleteFolder", "deleteTag"] as const) {
      expect(decide({ ...DELETE, confirmDelete: false }, { op }, { touches: 2, title: "Work" }).kind).toBe("allow");
      expect(decide({ ...DELETE, confirmDelete: true }, { op }, { touches: 2, title: "Work", what: "Delete the list “Work” and its 2 tasks" })).toEqual({ kind: "ask", summary: "Delete the list “Work” and its 2 tasks" });
      expect(decide({ ...DELETE, confirmDelete: false }, { op }, { touches: BULK_LIMIT + 1, title: "Work" }).kind).toBe("ask");
    }
  });
  it("calendar is only reachable with the calendar scope", () => {
    expect(decide(DELETE, req("events"))).toEqual({ kind: "deny", missing: "calendar" });
    expect(decide(grant(["calendar"]), req("events"))).toEqual({ kind: "allow" });
    expect(decide(grant(["calendar"]), req("list"))).toEqual({ kind: "deny", missing: "read" });
  });
  it("tools is always allowed", () => {
    expect(decide(grant([]), req("tools"))).toEqual({ kind: "allow" });
  });
});

describe("decide: deletes and bulk changes ask", () => {
  const del = (args: Record<string, unknown> = {}) => req("delete", { id: ID, ...args });
  it("a delete asks unless the grant turned the confirmation off", () => {
    expect(decide(DELETE, del(), { touches: 1, title: "Plan trip" })).toEqual({ kind: "ask", summary: "Delete “Plan trip”" });
    expect(decide(grant(["delete"], false), del(), { touches: 1, title: "Plan trip" })).toEqual({ kind: "allow" });
  });
  it("more than five tasks asks, even with the delete confirmation off", () => {
    const off = grant(["delete"], false);
    expect(decide(off, del({ withSubtasks: true }), { touches: 5, title: "Plan trip" })).toEqual({ kind: "allow" });
    expect(decide(off, del({ withSubtasks: true }), { touches: 6, title: "Plan trip" })).toEqual({ kind: "ask", summary: "Delete “Plan trip” and its 5 subtasks" });
    expect(decide(DELETE, del({ withSubtasks: true }), { touches: 8, title: "Plan trip" })).toEqual({ kind: "ask", summary: "Delete “Plan trip” and its 7 subtasks" });
    // Completing a task in chat also completes its open subtasks.
    expect(decide(EDIT, req("complete", { id: ID }), { touches: 6, title: "Move" })).toEqual({ kind: "ask", summary: "Complete “Move” and its 5 subtasks" });
  });
  it("all or following on a series asks; this occurrence doesn't", () => {
    const series = { touches: 1, title: "Standup", series: true };
    expect(decide(EDIT, req("update", { id: ID, title: "x", scope: "all" }), series)).toEqual({ kind: "ask", summary: "Change every occurrence of “Standup”" });
    expect(decide(EDIT, req("update", { id: ID, title: "x", scope: "following" }), series)).toEqual({ kind: "ask", summary: "Change “Standup” from this occurrence on" });
    expect(decide(EDIT, req("update", { id: ID, title: "x" }), series)).toEqual({ kind: "allow" });
    expect(decide(EDIT, req("complete", { id: ID, scope: "all" }), series)).toEqual({ kind: "ask", summary: "Complete every occurrence of “Standup”" });
    // all on a plain task is one task.
    expect(decide(EDIT, req("update", { id: ID, title: "x", scope: "all" }), { touches: 1, title: "Once" })).toEqual({ kind: "allow" });
  });
  it("never lets a call past its scope: a missing scope denies before anything asks", () => {
    expect(decide(EDIT, del({ withSubtasks: true }), { touches: 9, title: "x" })).toEqual({ kind: "deny", missing: "delete" });
  });
  it("reads never ask, whatever they touch", () => {
    expect(decide(READ, req("list"), { touches: 200, title: "x" })).toEqual({ kind: "allow" });
  });
  it("a view-only list is not a scope matter: the grant allows, the list check refuses later", () => {
    // decide never sees lists; the caller's mayEdit check refuses the write whatever the grant says.
    expect(decide(DELETE, req("update", { id: ID, title: "x" }))).toEqual({ kind: "allow" });
  });
});

describe("gate: what an enforcement point does with a decision", () => {
  it("until approvals ship, ask runs as today and is noted", () => {
    expect(gate({ kind: "ask", summary: "Delete “x”" }, false)).toEqual({ run: true, wouldAsk: "Delete “x”" });
    expect(gate({ kind: "allow" }, false)).toEqual({ run: true, wouldAsk: null });
  });
  it("once approvals are live, ask waits", () => {
    expect(gate({ kind: "ask", summary: "Delete “x”" }, true)).toMatchObject({ run: false, pending: "Delete “x”" });
    expect(gate({ kind: "allow" }, true)).toEqual({ run: true, wouldAsk: null });
  });
  it("deny refuses either way, naming the access and where to change it", () => {
    for (const live of [false, true]) {
      const g = gate({ kind: "deny", missing: "delete" }, live);
      expect(g.run).toBe(false);
      expect(!g.run && g.message).toMatch(/can't delete tasks.*Settings → Connections/);
    }
  });
});

describe("filtered tool list", () => {
  it("lists only the ops the scopes allow", () => {
    expect(toolOps(READ.scopes)).not.toContain("add");
    expect(toolOps(READ.scopes)).toContain("plan");
    expect(toolOps(ADD.scopes)).toEqual(["add"]);
    expect(toolOps(EDIT.scopes)).not.toContain("delete");
    expect(toolOps(EDIT.scopes)).not.toContain("events");
    expect(toolOps(THIS_COMPUTER_CLI.scopes).sort()).toEqual([...new Set(Object.values(TOOL_OP))].sort());
  });
});

describe("chat commands", () => {
  it("match D288's add-only set: only add and the chat's own commands without read", () => {
    const free = Object.entries(CHAT_COMMAND_SCOPE).filter(([, s]) => s === null || s === "add").map(([c]) => c).sort();
    expect(free).toEqual(["add", "help", "start"]);
    expect(CHAT_COMMAND_SCOPE.delete).toBe("delete");
    expect(CHAT_COMMAND_SCOPE.done).toBe("write");
    expect(CHAT_COMMAND_SCOPE.today).toBe("read");
  });
});

describe("the access picker (D379)", () => {
  it("presets keep Calendar, and Delete only while editing", () => {
    expect(withLevel([], "read", "local")).toEqual(["read"]);
    expect(withLevel(["read", "calendar"], "add", "local")).toEqual(["read", "add", "calendar"]);
    expect(withLevel(["read"], "edit", "remote")).toEqual(["read", "add", "write"]);
    expect(withLevel(normaliseScopes(["delete", "calendar"]), "add", "local")).toEqual(["read", "add", "calendar"]);
    // A chat or webhook that adds reads nothing (D370).
    expect(withLevel(["read"], "add", "webhook")).toEqual(["add"]);
    expect(withLevel(["read"], "add", "webhook")).toEqual(["add"]);
    expect(levelOf(["add"])).toBe("add");
    expect(levelOf(normaliseScopes(["delete"]))).toBe("edit");
    expect(levelOf(["calendar"])).toBe("read");
  });
  it("toggles: Delete brings editing, and off keeps editing", () => {
    expect(withToggle(["read"], "delete", true)).toEqual(["read", "add", "write", "delete"]);
    expect(withToggle(normaliseScopes(["delete"]), "delete", false)).toEqual(["read", "add", "write"]);
    expect(withToggle(["read"], "calendar", true)).toEqual(["read", "calendar"]);
    expect(withToggle(["read", "calendar"], "calendar", false)).toEqual(["read"]);
  });
  it("labels and narrowing", () => {
    expect(accessLabel(["read"])).toBe("Read only");
    expect(accessLabel(["add"])).toBe("Add tasks");
    expect(accessLabel(normaliseScopes(["delete", "calendar"]))).toBe("Edit tasks, calendar, delete");
    expect(accessLabel(["calendar"])).toBe("Calendar");
    expect(accessLabel([])).toBe("No access");
    expect(narrower(["read"], ["read", "add"])).toBe(true);
    expect(narrower(["read", "calendar"], ["read", "add"])).toBe(false);
  });
  it("reads local grants from storage, the CLI's by default", () => {
    expect(parseLocalGrants(null)).toEqual([CLI_GRANT]);
    const hash = "a".repeat(64);
    expect(parseLocalGrants([{ id: "x", name: "Cursor", scopes: ["write", "admin"], hash, createdAt: "2026-11-28", lastUsedAt: null }, { id: "y", name: "No hash" }, "junk", { id: "cli", name: "This computer's CLI", scopes: ["read"], confirmDelete: false }])).toEqual([
      { id: "x", name: "Cursor", kind: "local", scopes: ["read", "add", "write"], confirmDelete: true, hash, createdAt: "2026-11-28", lastUsedAt: null },
      { id: "cli", name: "This computer's CLI", kind: "local", scopes: ["read"], confirmDelete: false, hash: null, createdAt: "", lastUsedAt: null },
    ]);
    // The CLI's entry removed stays removed.
    expect(parseLocalGrants([])).toEqual([]);
  });
});
