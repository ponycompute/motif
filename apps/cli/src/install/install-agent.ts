import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { commandLine, type Launcher, mcpServerEntry } from "./launcher";
import { skillMarkdown } from "./skill";

export {
  commandLine,
  INSTALLED_LAUNCHER,
  type Launcher,
  launcherFor,
  npxLauncher,
} from "./launcher";

export const AGENTS = ["claude", "cursor", "codex", "gemini"] as const;

/** Cursor replaces this in mcp.json with the open workspace's path. */
// biome-ignore lint/suspicious/noTemplateCurlyInString: a Cursor config variable, not a JS template.
export const CURSOR_WORKSPACE_FOLDER = "${workspaceFolder}";
export type AgentName = (typeof AGENTS)[number];

export interface InstallOptions {
  projectDirectory: string;
  /** Where Codex keeps its config. Defaults to ~/.codex, or $CODEX_HOME. */
  codexHome: string;
  /** How the agent starts Motif: the installed command, or npx. */
  launcher: Launcher;
}

export interface InstallResult {
  /** Files written, absolute. */
  changed: string[];
  /** Files that already had Motif set up. */
  unchanged: string[];
  /** What the user does next, in one or two sentences. */
  next: string;
}

type McpServerEntry = Launcher;

async function readText(file: string): Promise<string | null> {
  try {
    return await readFile(file, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return null;
    }
    throw error;
  }
}

async function writeText(file: string, content: string): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, content);
}

/** Adds Motif to the "mcpServers" object of a JSON config, keeping everything else in it. */
async function mergeMcpJson(
  file: string,
  entry: McpServerEntry,
  result: InstallResult,
): Promise<void> {
  const existing = await readText(file);
  let config: Record<string, unknown> = {};
  if (existing !== null && existing.trim() !== "") {
    try {
      config = JSON.parse(existing) as Record<string, unknown>;
    } catch {
      throw new Error(
        `${file} is not valid JSON, so Motif left it alone. Fix it, or add this under "mcpServers" yourself: "motif": ${JSON.stringify(entry)}`,
      );
    }
  }
  const servers = (config.mcpServers ?? {}) as Record<string, unknown>;
  if (JSON.stringify(servers.motif) === JSON.stringify(entry)) {
    result.unchanged.push(file);
    return;
  }
  config.mcpServers = { ...servers, motif: entry };
  await writeText(file, `${JSON.stringify(config, null, 2)}\n`);
  result.changed.push(file);
}

async function writeIfDifferent(
  file: string,
  content: string,
  result: InstallResult,
): Promise<void> {
  if ((await readText(file)) === content) {
    result.unchanged.push(file);
    return;
  }
  await writeText(file, content);
  result.changed.push(file);
}

/**
 * Connects a coding agent to Motif. Project-scoped config where the agent has it, so the
 * setting travels with the repository; Codex only has a user-wide config, which works for
 * every project because Codex starts MCP servers in the directory it was started in.
 */
export async function installAgent(
  agent: AgentName,
  options: InstallOptions,
): Promise<InstallResult> {
  const { projectDirectory, launcher } = options;
  const result: InstallResult = { changed: [], unchanged: [], next: "" };
  switch (agent) {
    case "claude":
      await mergeMcpJson(
        path.join(projectDirectory, ".mcp.json"),
        mcpServerEntry(launcher),
        result,
      );
      await writeIfDifferent(
        path.join(projectDirectory, ".claude", "skills", "motif", "SKILL.md"),
        skillMarkdown(commandLine(launcher, "export")),
        result,
      );
      result.next =
        'Start Claude Code in this folder and approve the "motif" MCP server when it asks. Then ask for a sprite, such as "draw a 16x16 slime and animate it idling".';
      break;
    case "cursor":
      await mergeMcpJson(
        path.join(projectDirectory, ".cursor", "mcp.json"),
        // Cursor may start MCP servers outside the workspace, so the project is passed explicitly.
        mcpServerEntry(launcher, ["--project", CURSOR_WORKSPACE_FOLDER]),
        result,
      );
      result.next =
        "Open this folder in Cursor and turn on the motif server under Settings → MCP if it is off. Then ask the agent for a sprite.";
      break;
    case "gemini":
      await mergeMcpJson(
        path.join(projectDirectory, ".gemini", "settings.json"),
        mcpServerEntry(launcher),
        result,
      );
      result.next =
        "Start Gemini CLI in this folder; /mcp lists motif when it is connected. Then ask for a sprite.";
      break;
    case "codex": {
      const file = path.join(options.codexHome, "config.toml");
      const existing = (await readText(file)) ?? "";
      if (/^\s*\[mcp_servers\.motif\]/m.test(existing)) {
        result.unchanged.push(file);
      } else {
        const entry = mcpServerEntry(launcher);
        const block = [
          "[mcp_servers.motif]",
          `command = ${JSON.stringify(entry.command)}`,
          `args = [${entry.args.map((arg) => JSON.stringify(arg)).join(", ")}]`,
        ].join("\n");
        const separator =
          existing === "" ? "" : existing.endsWith("\n") ? "\n" : "\n\n";
        await writeText(file, `${existing}${separator}${block}\n`);
        result.changed.push(file);
      }
      result.next =
        "Start Codex in any project folder; Motif uses the folder Codex runs in. Then ask for a sprite.";
      break;
    }
  }
  return result;
}
