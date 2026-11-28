import { describe, expect, it } from "vitest";
import { agentSnippets } from "./agentSetup";

describe("agent setup snippets", () => {
  it("without a token: the CLI reads agent.json", () => {
    const s = agentSnippets("momentum", "C:\Momentum\momentum-cli.exe");
    expect(s.map((x) => x.name)).toEqual(["Claude Code", "Claude Desktop", "Cursor", "Codex", "Gemini CLI"]);
    expect(s[0].text).toBe("claude mcp add momentum -- momentum mcp");
    expect(JSON.parse(s[1].text).mcpServers.momentum).toEqual({ command: "C:\Momentum\momentum-cli.exe", args: ["mcp"] });
  });
  it("with an agent's own token: every setup passes MOMENTUM_TOKEN", () => {
    const s = agentSnippets("C:\Program Files\Momentum\momentum-cli.exe", "", "abc");
    expect(s[0].text).toBe('claude mcp add momentum -e MOMENTUM_TOKEN=abc -- "C:\Program Files\Momentum\momentum-cli.exe" mcp');
    expect(JSON.parse(s[2].text).mcpServers.momentum.env).toEqual({ MOMENTUM_TOKEN: "abc" });
    expect(s[3].text).toContain('env = { MOMENTUM_TOKEN = "abc" }');
    expect(s[s.length - 1].text).toBe("MOMENTUM_TOKEN=abc");
  });
});
