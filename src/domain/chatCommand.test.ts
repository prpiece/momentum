import { describe, expect, it } from "vitest";
import { parseChatCommand, pickTask } from "./chatCommand";

describe("chat commands (D403)", () => {
  it("tells text from commands", () => {
    expect(parseChatCommand("  see you at 5 ")).toEqual({ kind: "text", text: "see you at 5" });
    expect(parseChatCommand("//add is a command")).toEqual({ kind: "text", text: "/add is a command" });
    expect(parseChatCommand("/add essay draft fri !high")).toEqual({ kind: "add", text: "essay draft fri !high" });
    expect(parseChatCommand("/DONE  essay ")).toEqual({ kind: "done", query: "essay" });
    expect(parseChatCommand("/assign book flights @sam")).toEqual({ kind: "assign", query: "book flights", who: "sam" });
    expect(parseChatCommand("/")).toEqual({ kind: "help" });
    expect(parseChatCommand("/help")).toEqual({ kind: "help" });
  });

  it("explains a command it can't run", () => {
    expect(parseChatCommand("/add").kind).toBe("invalid");
    expect(parseChatCommand("/assign essay").kind).toBe("invalid");
    expect(parseChatCommand("/dance")).toEqual({ kind: "invalid", reason: "No command /dance. Try /help." });
  });

  it("picks the task a command means", () => {
    const open = [
      { id: "1", title: "Essay draft" },
      { id: "2", title: "Book flights" },
      { id: "3", title: "Book hostel" },
    ];
    expect(pickTask("essay draft", open)).toEqual({ kind: "one", task: open[0] });
    expect(pickTask("flights", open)).toEqual({ kind: "one", task: open[1] });
    expect(pickTask("groceries", open)).toEqual({ kind: "none" });
    expect(pickTask("book", open).kind).toBe("many");
  });
});
