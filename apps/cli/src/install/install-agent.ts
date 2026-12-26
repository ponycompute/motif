import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  AGENT_NAMES,
  type AgentName,
  type InstallStep,
  type SkillsState,
} from "@motif/session";
import { type Launcher, mcpServerEntry } from "./launcher";
import { SKILL_FILES, skillFor } from "./skills";

export {
  commandLine,
  INSTALLED_LAUNCHER,
  type Launcher,
  launcherFor,
  npxLauncher,
} from "./launcher";

export const AGENTS = AGENT_NAMES;
export type { AgentName };

/** Cursor replaces this in mcp.json with the open workspace's path. */
// biome-ignore lint/suspicious/noTemplateCurlyInString: a Cursor config variable, not a JS template.
export const CURSOR_WORKSPACE_FOLDER = "${workspaceFolder}";

export interface AgentLocations {
  projectDirectory: string;
  /** The user's home folder, where Claude Code keeps its config, and Claude Code and Codex their skills. */
  homeDirectory: string;
  /** Where Codex keeps its config. Defaults to ~/.codex, or $CODEX_HOME. */
  codexHome: string;
}

export interface InstallOptions extends AgentLocations {
  /** How the agent starts Motif: the installed command, or npx. */
  launcher: Launcher;
  /** Told about each file as it is written or found to be right already. */
  onStep?: (step: InstallStep) => void;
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

/** The file holding Motif's entry for an agent: in the project, except for Claude Code and Codex. */
export function agentConfigFile(
  agent: AgentName,
  locations: AgentLocations,
): string {
  const { projectDirectory, homeDirectory, codexHome } = locations;
  switch (agent) {
    case "claude":
      return path.join(homeDirectory, ".claude.json");
    case "cursor":
      return path.join(projectDirectory, ".cursor", "mcp.json");
    case "gemini":
      return path.join(projectDirectory, ".gemini", "settings.json");
    case "codex":
      return path.join(codexHome, "config.toml");
  }
}

/**
 * The folder an agent loads skills from, with the same reach as its config. Codex, Cursor and
 * Gemini CLI all read .agents/skills, so agents set up in one project share a copy.
 */
export function agentSkillsDirectory(
  agent: AgentName,
  { projectDirectory, homeDirectory }: AgentLocations,
): string {
  switch (agent) {
    case "claude":
      return path.join(homeDirectory, ".claude", "skills");
    case "codex":
      return path.join(homeDirectory, ".agents", "skills");
    case "cursor":
    case "gemini":
      return path.join(projectDirectory, ".agents", "skills");
  }
}

/** The entry an agent's config gets. Cursor may start servers outside the workspace, so it passes the project. */
export function entryFor(agent: AgentName, launcher: Launcher): McpServerEntry {
  return agent === "cursor"
    ? mcpServerEntry(launcher, ["--project", CURSOR_WORKSPACE_FOLDER])
    : mcpServerEntry(launcher);
}

export const entryCommand = (entry: McpServerEntry): string =>
  [entry.command, ...entry.args].join(" ");

const CODEX_TABLE = /^\[mcp_servers\.motif\][^\S\n]*$/m;

/** Motif's table in a Codex config.toml: from its header to the next table or the end. */
function findCodexTable(
  toml: string,
): { start: number; end: number; text: string } | null {
  const header = CODEX_TABLE.exec(toml);
  if (!header) {
    return null;
  }
  const rest = toml.slice(header.index + header[0].length);
  const nextTable = /^\s*\[/m.exec(rest);
  const end =
    header.index +
    header[0].length +
    (nextTable ? nextTable.index : rest.length);
  return { start: header.index, end, text: toml.slice(header.index, end) };
}

function codexBlock(entry: McpServerEntry): string {
  return [
    "[mcp_servers.motif]",
    `command = ${JSON.stringify(entry.command)}`,
    `args = [${entry.args.map((arg) => JSON.stringify(arg)).join(", ")}]`,
  ].join("\n");
}

/** Motif's command in a Codex table, read back from the form Motif writes it in. */
function codexCommand(table: string): string {
  const command = /^command\s*=\s*(".*")\s*$/m.exec(table)?.[1];
  const args = /^args\s*=\s*(\[.*\])\s*$/m.exec(table)?.[1];
  try {
    return entryCommand({
      command: command ? (JSON.parse(command) as string) : "?",
      args: args ? (JSON.parse(args) as string[]) : [],
    });
  } catch {
    return table.split("\n").slice(1).join(" ").trim();
  }
}

/** The command an agent's config starts Motif with, or null when Motif is not set up there. */
export async function configuredCommand(
  agent: AgentName,
  locations: AgentLocations,
): Promise<string | null> {
  const text = await readText(agentConfigFile(agent, locations));
  if (text === null) {
    return null;
  }
  if (agent === "codex") {
    const table = findCodexTable(text);
    return table ? codexCommand(table.text) : null;
  }
  try {
    const config = JSON.parse(text) as {
      mcpServers?: { motif?: { command?: unknown; args?: unknown } };
    };
    const motif = config.mcpServers?.motif;
    if (!motif || typeof motif.command !== "string") {
      return null;
    }
    return entryCommand({
      command: motif.command,
      args: Array.isArray(motif.args) ? motif.args.map(String) : [],
    });
  } catch {
    return null;
  }
}

/** Whether an agent has Motif's skills, as connecting it now would write them. */
export async function installedSkills(
  agent: AgentName,
  { launcher, ...locations }: InstallOptions,
): Promise<SkillsState> {
  const directory = agentSkillsDirectory(agent, locations);
  const files = await Promise.all(
    Object.entries(SKILL_FILES).map(async ([file, content]) => ({
      wanted: skillFor(content, launcher),
      found: await readText(path.join(directory, file)),
    })),
  );
  if (files.every(({ found }) => found === null)) {
    return "missing";
  }
  return files.every(({ found, wanted }) => found === wanted)
    ? "current"
    : "outdated";
}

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

/** Keeps what an install wrote and found, and reports each file as it goes. */
interface Recorder {
  result: InstallResult;
  wrote(file: string): void;
  kept(file: string): void;
}

function createRecorder(
  onStep: (step: InstallStep) => void = () => {},
): Recorder {
  const result: InstallResult = { changed: [], unchanged: [], next: "" };
  return {
    result,
    wrote(file) {
      result.changed.push(file);
      onStep({ kind: "done", text: "Wrote", file });
    },
    kept(file) {
      result.unchanged.push(file);
      onStep({ kind: "kept", text: "Up to date", file });
    },
  };
}

/** Adds Motif to the "mcpServers" object of a JSON config, keeping everything else in it. */
async function mergeMcpJson(
  file: string,
  entry: McpServerEntry,
  result: Recorder,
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
    result.kept(file);
    return;
  }
  config.mcpServers = { ...servers, motif: entry };
  await writeText(file, `${JSON.stringify(config, null, 2)}\n`);
  result.wrote(file);
}

async function writeIfDifferent(
  file: string,
  content: string,
  result: Recorder,
): Promise<void> {
  if ((await readText(file)) === content) {
    result.kept(file);
    return;
  }
  await writeText(file, content);
  result.wrote(file);
}

/**
 * Connects a coding agent to Motif and gives it Motif's skills. Claude Code and Codex get it user-wide, which works for
 * every project because they start MCP servers in the folder they run in. Cursor and Gemini
 * CLI get it in the project.
 */
export async function installAgent(
  agent: AgentName,
  options: InstallOptions,
): Promise<InstallResult> {
  const { launcher } = options;
  const recorder = createRecorder(options.onStep);
  const { result } = recorder;
  switch (agent) {
    case "claude":
      await mergeMcpJson(
        agentConfigFile(agent, options),
        entryFor(agent, launcher),
        recorder,
      );
      result.next =
        'Start Claude Code in any project folder; Motif uses the folder Claude Code runs in. Then ask for a sprite, such as "draw a 16x16 slime and animate it idling".';
      break;
    case "cursor":
      await mergeMcpJson(
        agentConfigFile(agent, options),
        entryFor(agent, launcher),
        recorder,
      );
      result.next =
        "Open this folder in Cursor and turn on the motif server under Settings → MCP if it is off. Then ask the agent for a sprite.";
      break;
    case "gemini":
      await mergeMcpJson(
        agentConfigFile(agent, options),
        entryFor(agent, launcher),
        recorder,
      );
      result.next =
        "Start Gemini CLI in this folder; /mcp lists motif when it is connected. Then ask for a sprite.";
      break;
    case "codex": {
      // Replaces Motif's own table if it starts Motif some other way, and leaves the rest of
      // the file as it was.
      const file = agentConfigFile(agent, options);
      const existing = (await readText(file)) ?? "";
      const block = codexBlock(entryFor(agent, launcher));
      const table = findCodexTable(existing);
      if (table && table.text.trimEnd() === block) {
        recorder.kept(file);
      } else if (table) {
        const after = existing.slice(table.end);
        await writeText(
          file,
          `${existing.slice(0, table.start)}${block}\n${after.startsWith("\n") || after === "" ? "" : "\n"}${after}`,
        );
        recorder.wrote(file);
      } else {
        const separator =
          existing === "" ? "" : existing.endsWith("\n") ? "\n" : "\n\n";
        await writeText(file, `${existing}${separator}${block}\n`);
        recorder.wrote(file);
      }
      result.next =
        "Start Codex in any project folder; Motif uses the folder Codex runs in. Then ask for a sprite.";
      break;
    }
  }
  const skillsDirectory = agentSkillsDirectory(agent, options);
  for (const [file, content] of Object.entries(SKILL_FILES)) {
    await writeIfDifferent(
      path.join(skillsDirectory, file),
      skillFor(content, launcher),
      recorder,
    );
  }
  return result;
}
