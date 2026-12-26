/** Everything on the page that depends on how Motif is released. */

export const SITE_URL = "https://motif.dievas.ai/";

export const REPOSITORY_URL = "https://github.com/ponycompute/motif";

/** The newest published release's signed .dmg, under the name the release workflow gives it on every release. */
export const DOWNLOAD_URL = `${REPOSITORY_URL}/releases/latest/download/Motif-mac-arm64.dmg`;

export const AGENTS = [
  { id: "claude", label: "Claude Code" },
  { id: "codex", label: "Codex" },
  { id: "cursor", label: "Cursor" },
  { id: "gemini", label: "Gemini CLI" },
] as const;

export type AgentId = (typeof AGENTS)[number]["id"];

/** Puts the `motif` command on the PATH, from the npm package each release publishes. */
export const COMMAND_SETUP = ["npm install -g motif-cli"];

export const connectCommand = (agent: AgentId): string =>
  `motif install ${agent}`;
