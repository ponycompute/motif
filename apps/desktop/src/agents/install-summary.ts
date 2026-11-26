import type { AgentName, InstallResult } from "@motif/cli/install";

export const AGENT_LABELS: Record<AgentName, string> = {
  claude: "Claude Code",
  cursor: "Cursor",
  codex: "Codex",
  gemini: "Gemini CLI",
};

export function mcpCommand(packageName: string): string {
  return `npx -y ${packageName} mcp`;
}

/** The message box text after connecting an agent: what changed, then what to do next. */
export function describeInstall(
  agent: AgentName,
  result: InstallResult,
  formatPath: (file: string) => string,
): { message: string; detail: string } {
  const label = AGENT_LABELS[agent];
  const sections: string[] = [];
  if (result.changed.length > 0) {
    sections.push(
      ["Wrote:", ...result.changed.map((file) => `  ${formatPath(file)}`)].join(
        "\n",
      ),
    );
  }
  if (result.unchanged.length > 0) {
    sections.push(
      [
        "Already set up:",
        ...result.unchanged.map((file) => `  ${formatPath(file)}`),
      ].join("\n"),
    );
  }
  sections.push(result.next);
  return {
    message:
      result.changed.length > 0
        ? `${label} is connected to Motif.`
        : `${label} was already connected to Motif.`,
    detail: sections.join("\n\n"),
  };
}
