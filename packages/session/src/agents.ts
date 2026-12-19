import { AGENT_LABELS } from "./protocol";

/** Whose logo an agent's edits carry in the activity list. */
export type AgentBrand = "claude" | "openai" | "cursor" | "gemini";

const BRANDS: [RegExp, AgentBrand][] = [
  [/claude|anthropic/i, "claude"],
  [/codex|openai|chatgpt|\bgpt/i, "openai"],
  [/cursor/i, "cursor"],
  [/gemini|google|antigravity/i, "gemini"],
];

/** Agents recognised by the name their MCP client reports, and how to show them. */
const KNOWN: [RegExp, string][] = [
  [/claude[-_ ]?code/i, AGENT_LABELS.claude],
  [/codex/i, AGENT_LABELS.codex],
  [/cursor/i, AGENT_LABELS.cursor],
  [/gemini/i, AGENT_LABELS.gemini],
  // Joins through the agent chat, not `motif install`.
  [/antigravity/i, "Antigravity"],
];

/** The brand behind an agent's MCP client name, or null for one Motif does not know. */
export function agentBrand(clientName: string): AgentBrand | null {
  return BRANDS.find(([pattern]) => pattern.test(clientName))?.[1] ?? null;
}

/**
 * How the activity list names an agent: "Claude Code" rather than "claude-code". Names
 * Motif does not recognise are shown as the client gave them.
 */
export function agentDisplayName(clientName: string): string {
  return KNOWN.find(([pattern]) => pattern.test(clientName))?.[1] ?? clientName;
}
