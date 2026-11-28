/*
 * Copy-paste setup for an agent that uses the `momentum` CLI's MCP server (D264). An agent with its own token
 * (D379) gets it in the MOMENTUM_TOKEN variable, which the CLI reads before agent.json.
 */
export const TOKEN_ENV = "MOMENTUM_TOKEN";

export type Snippet = { name: string; where: string; text: string };

/** One setup per agent. `cmd` is how it should call the CLI: `momentum` on PATH, else the absolute path. */
export function agentSnippets(cmd: string, absolute: string, token?: string): Snippet[] {
  const env = token ? { env: { [TOKEN_ENV]: token } } : {};
  const server = (command: string) => JSON.stringify({ mcpServers: { momentum: { command, args: ["mcp"], ...env } } }, null, 2);
  const q = cmd.includes(" ") ? `"${cmd}"` : cmd;
  return [
    { name: "Claude Code", where: "Run in a terminal", text: `claude mcp add momentum${token ? ` -e ${TOKEN_ENV}=${token}` : ""} -- ${q} mcp` },
    { name: "Claude Desktop", where: "claude_desktop_config.json (Settings → Developer → Edit Config)", text: server(absolute || cmd) },
    { name: "Cursor", where: "~/.cursor/mcp.json", text: server(cmd) },
    { name: "Codex", where: "~/.codex/config.toml", text: `[mcp_servers.momentum]\ncommand = '${cmd}'\nargs = ["mcp"]${token ? `\nenv = { ${TOKEN_ENV} = "${token}" }` : ""}` },
    { name: "Gemini CLI", where: "~/.gemini/settings.json", text: server(cmd) },
    ...(token ? [{ name: "Anything else", where: "Set this variable where the agent runs the momentum command", text: `${TOKEN_ENV}=${token}` }] : []),
  ];
}
