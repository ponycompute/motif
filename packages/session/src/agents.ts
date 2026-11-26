import { AGENT_LABELS, type AgentName } from "./protocol";

/** Whose logo an agent's edits carry in the activity list. */
export type AgentBrand = "claude" | "openai" | "cursor" | "gemini";

const BRANDS: [RegExp, AgentBrand][] = [
  [/claude|anthropic/i, "claude"],
  [/codex|openai|chatgpt|\bgpt/i, "openai"],
  [/cursor/i, "cursor"],
  [/gemini|google/i, "gemini"],
];

/** The agents `motif install` sets up, recognised by the name their MCP client reports. */
const KNOWN: [RegExp, AgentName][] = [
  [/claude[-_ ]?code/i, "claude"],
  [/codex/i, "codex"],
  [/cursor/i, "cursor"],
  [/gemini/i, "gemini"],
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
  const known = KNOWN.find(([pattern]) => pattern.test(clientName))?.[1];
  return known ? AGENT_LABELS[known] : clientName;
}
