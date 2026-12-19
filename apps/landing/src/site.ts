/**
 * Everything on the page that depends on how Motif is released. The npm name is not final
 * yet, so it lives here and nowhere else.
 */
export const PACKAGE_NAME = "motif-cli";

/** The newest published release's signed .dmg, under the name the release workflow gives it on every release. */
export const DOWNLOAD_URL =
  "https://github.com/ponycompute/motif/releases/latest/download/Motif-mac-arm64.dmg";

export const AGENTS = [
  { id: "claude", label: "Claude Code" },
  { id: "codex", label: "Codex" },
  { id: "cursor", label: "Cursor" },
  { id: "gemini", label: "Gemini CLI" },
] as const;

export type AgentId = (typeof AGENTS)[number]["id"];

export const installCommand = (agent: AgentId): string =>
  `npx ${PACKAGE_NAME} install ${agent}`;
