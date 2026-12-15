import type { ChatAgent } from "@motif/session";

/**
 * ACP adapters for agents without ACP of their own, pinned so every Motif runs the
 * version it was tested with. npx fetches them on first use.
 */
export const CLAUDE_ADAPTER = "@agentclientprotocol/claude-agent-acp@0.117.1";
export const CODEX_ADAPTER = "@agentclientprotocol/codex-acp@2.15.0";

/**
 * Makes the Claude adapter refuse claude.ai subscription sign-in, as JetBrains runs it.
 * Anthropic's terms do not let other apps offer it, so it is off unless the user turns
 * on "Use my Claude login" in settings.
 */
export const HIDE_CLAUDE_AUTH = "--hide-claude-auth";

export interface AgentCommand {
  command: string;
  args: string[];
  /** What to tell the user when the command is not installed. */
  install: string;
  /** How the user signs in, for when the agent says it needs that first. */
  login: string;
}

/** How to start each agent as an ACP server over stdio. */
export function agentCommand(
  agent: ChatAgent,
  options: { claudeSubscription: boolean },
): AgentCommand {
  switch (agent) {
    case "antigravity":
      return {
        command: "agy",
        args: ["acp"],
        install: "Install the Antigravity CLI (agy) first.",
        login: "Run `agy login` in a terminal, then start the chat again.",
      };
    case "claude":
      return {
        command: "npx",
        args: [
          "-y",
          CLAUDE_ADAPTER,
          ...(options.claudeSubscription ? [] : [HIDE_CLAUDE_AUTH]),
        ],
        install: "Install Node.js (for npx) first.",
        login: options.claudeSubscription
          ? "Run `claude` in a terminal and sign in, or set ANTHROPIC_API_KEY in your shell, then start the chat again."
          : "Set ANTHROPIC_API_KEY in your shell profile, then start the chat again. To use your Claude login instead, turn on “Use my Claude login” in Settings → Agents.",
      };
    case "codex":
      return {
        command: "npx",
        args: ["-y", CODEX_ADAPTER],
        install: "Install Node.js (for npx) first.",
        login: "Run `codex login` in a terminal, then start the chat again.",
      };
  }
}
