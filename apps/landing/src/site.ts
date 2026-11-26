/**
 * Everything on the page that depends on how Motif is released. The npm name and the
 * download are not final yet, so they live here and nowhere else.
 */
export const PACKAGE_NAME = "motif-cli";

// TODO(release): point at the signed .dmg once there is a public download.
export const DOWNLOAD_URL = "#download";

export const AGENTS = [
  { id: "claude", label: "Claude Code" },
  { id: "codex", label: "Codex" },
  { id: "cursor", label: "Cursor" },
  { id: "gemini", label: "Gemini CLI" },
] as const;

export type AgentId = (typeof AGENTS)[number]["id"];

export const installCommand = (agent: AgentId): string =>
  `npx ${PACKAGE_NAME} install ${agent}`;
