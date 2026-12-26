import { expect, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  CURSOR_WORKSPACE_FOLDER,
  configuredCommand,
  INSTALLED_LAUNCHER,
  installAgent,
  installedSkills,
  npxLauncher,
} from "./install-agent";
import { SKILL_FILES } from "./skills";

const skillPaths = (directory: string): string[] =>
  Object.keys(SKILL_FILES).map((file) => path.join(directory, file));

async function withDirectories(
  body: (project: string, codexHome: string) => Promise<void>,
): Promise<void> {
  const root = await mkdtemp(path.join(tmpdir(), "motif-install-"));
  try {
    await body(path.join(root, "game"), path.join(root, "codex"));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

/** The fake home folder sits beside the fake Codex home. */
const homeFor = (codexHome: string): string =>
  path.join(path.dirname(codexHome), "home");

const options = (projectDirectory: string, codexHome: string) => ({
  projectDirectory,
  homeDirectory: homeFor(codexHome),
  codexHome,
  launcher: npxLauncher("motif-cli"),
});

test("claude: user-wide ~/.claude.json and skills, keeping the rest", () =>
  withDirectories(async (project, codexHome) => {
    const home = homeFor(codexHome);
    const config = path.join(home, ".claude.json");
    await Bun.write(
      config,
      JSON.stringify({ mcpServers: { other: { command: "x" } }, extra: 1 }),
    );
    const first = await installAgent("claude", options(project, codexHome));
    expect(first.changed).toEqual([
      config,
      ...skillPaths(path.join(home, ".claude/skills")),
    ]);
    expect(JSON.parse(await readFile(config, "utf8"))).toEqual({
      mcpServers: {
        other: { command: "x" },
        motif: { command: "npx", args: ["-y", "motif-cli", "mcp"] },
      },
      extra: 1,
    });
    const skill = await readFile(
      path.join(home, ".claude/skills/motif/SKILL.md"),
      "utf8",
    );
    expect(skill).toStartWith("---\nname: motif\n");
    expect(skill).toContain("npx motif-cli export");

    const second = await installAgent("claude", options(project, codexHome));
    expect(second.changed).toEqual([]);
    expect(second.unchanged).toEqual(first.changed);
  }));

test("cursor passes the workspace folder as the project", () =>
  withDirectories(async (project, codexHome) => {
    await installAgent("cursor", options(project, codexHome));
    const config = JSON.parse(
      await readFile(path.join(project, ".cursor/mcp.json"), "utf8"),
    );
    expect(config.mcpServers.motif.args).toEqual([
      "-y",
      "motif-cli",
      "mcp",
      "--project",
      CURSOR_WORKSPACE_FOLDER,
    ]);
    expect(CURSOR_WORKSPACE_FOLDER).toBe(["$", "{workspaceFolder}"].join(""));
  }));

test("gemini writes .gemini/settings.json", () =>
  withDirectories(async (project, codexHome) => {
    await installAgent("gemini", options(project, codexHome));
    const config = JSON.parse(
      await readFile(path.join(project, ".gemini/settings.json"), "utf8"),
    );
    expect(config.mcpServers.motif.command).toBe("npx");
  }));

test("codex appends one table to config.toml and leaves the rest alone", () =>
  withDirectories(async (project, codexHome) => {
    const config = path.join(codexHome, "config.toml");
    await Bun.write(
      config,
      "[mcp_servers]\n\n[tui]\nscreen_reader_detection_done = true",
    );
    await installAgent("codex", options(project, codexHome));
    expect(await readFile(config, "utf8")).toBe(
      '[mcp_servers]\n\n[tui]\nscreen_reader_detection_done = true\n\n[mcp_servers.motif]\ncommand = "npx"\nargs = ["-y", "motif-cli", "mcp"]\n',
    );
    const again = await installAgent("codex", options(project, codexHome));
    expect(again.changed).toEqual([]);
    const parsed = Bun.TOML.parse(await readFile(config, "utf8")) as {
      mcp_servers: { motif: { args: string[] } };
    };
    expect(parsed.mcp_servers.motif.args).toEqual(["-y", "motif-cli", "mcp"]);
  }));

test("a broken JSON config is left untouched with a way forward", () =>
  withDirectories(async (project, codexHome) => {
    const config = path.join(homeFor(codexHome), ".claude.json");
    await Bun.write(config, "{ not json");
    await expect(
      installAgent("claude", options(project, codexHome)),
    ).rejects.toThrow("is not valid JSON, so Motif left it alone");
    expect(await readFile(config, "utf8")).toBe("{ not json");
    await writeFile(config, "");
  }));

test("an installed motif is written as the motif command", () =>
  withDirectories(async (project, codexHome) => {
    await installAgent("claude", {
      ...options(project, codexHome),
      launcher: INSTALLED_LAUNCHER,
    });
    const home = homeFor(codexHome);
    const config = JSON.parse(
      await readFile(path.join(home, ".claude.json"), "utf8"),
    );
    expect(config.mcpServers.motif).toEqual({
      command: "motif",
      args: ["mcp"],
    });
    const skill = await readFile(
      path.join(home, ".claude/skills/motif/SKILL.md"),
      "utf8",
    );
    expect(skill).toContain("`motif export`");
  }));

test("configuredCommand reads back what each agent's config starts", () =>
  withDirectories(async (project, codexHome) => {
    const locations = {
      projectDirectory: project,
      homeDirectory: homeFor(codexHome),
      codexHome,
    };
    expect(await configuredCommand("claude", locations)).toBeNull();
    await installAgent("claude", options(project, codexHome));
    await installAgent("cursor", {
      ...locations,
      launcher: INSTALLED_LAUNCHER,
    });
    await installAgent("codex", options(project, codexHome));
    expect(await configuredCommand("claude", locations)).toBe(
      "npx -y motif-cli mcp",
    );
    expect(await configuredCommand("cursor", locations)).toBe(
      `motif mcp --project ${CURSOR_WORKSPACE_FOLDER}`,
    );
    expect(await configuredCommand("codex", locations)).toBe(
      "npx -y motif-cli mcp",
    );
    expect(await configuredCommand("gemini", locations)).toBeNull();
  }));

test("codex: reconnecting rewrites only Motif's table", () =>
  withDirectories(async (project, codexHome) => {
    const config = path.join(codexHome, "config.toml");
    await Bun.write(
      config,
      [
        'model = "x"',
        "",
        "[mcp_servers.motif]",
        'command = "npx"',
        'args = ["-y", "motif-cli", "mcp"]',
        "",
        "[mcp_servers.motif.env]",
        'A = "1"',
        "",
        "[tui]",
        "x = 1",
        "",
      ].join("\n"),
    );
    const result = await installAgent("codex", {
      ...options(project, codexHome),
      launcher: INSTALLED_LAUNCHER,
    });
    expect(result.changed).toEqual([
      config,
      ...skillPaths(path.join(homeFor(codexHome), ".agents/skills")),
    ]);
    const parsed = Bun.TOML.parse(await readFile(config, "utf8")) as {
      model: string;
      mcp_servers: { motif: { command: string; args: string[]; env: object } };
      tui: { x: number };
    };
    expect(parsed.model).toBe("x");
    expect(parsed.mcp_servers.motif.command).toBe("motif");
    expect(parsed.mcp_servers.motif.args).toEqual(["mcp"]);
    expect(parsed.mcp_servers.motif.env).toEqual({ A: "1" });
    expect(parsed.tui.x).toBe(1);
    const again = await installAgent("codex", {
      ...options(project, codexHome),
      launcher: INSTALLED_LAUNCHER,
    });
    expect(again.changed).toEqual([]);
  }));

test("cursor and gemini share one copy of the skills in the project", () =>
  withDirectories(async (project, codexHome) => {
    const skills = skillPaths(path.join(project, ".agents/skills"));
    const cursor = await installAgent("cursor", options(project, codexHome));
    expect(cursor.changed).toEqual([
      path.join(project, ".cursor/mcp.json"),
      ...skills,
    ]);
    const gemini = await installAgent("gemini", options(project, codexHome));
    expect(gemini.unchanged).toEqual(skills);
  }));

test("installedSkills tells missing, current and outdated skills apart", () =>
  withDirectories(async (project, codexHome) => {
    const install = options(project, codexHome);
    expect(await installedSkills("claude", install)).toBe("missing");
    await installAgent("claude", install);
    expect(await installedSkills("claude", install)).toBe("current");
    await writeFile(
      path.join(install.homeDirectory, ".claude/skills/motif/SKILL.md"),
      "an older version",
    );
    expect(await installedSkills("claude", install)).toBe("outdated");
  }));

test("each file is reported as it is written, and as up to date the next time", () =>
  withDirectories(async (project, codexHome) => {
    const steps: string[] = [];
    const install = {
      ...options(project, codexHome),
      onStep: (step: { kind: string; file?: string }) =>
        steps.push(`${step.kind} ${step.file}`),
    };
    const first = await installAgent("claude", install);
    expect(steps).toEqual(first.changed.map((file) => `done ${file}`));
    steps.length = 0;
    await installAgent("claude", install);
    expect(steps).toEqual(first.changed.map((file) => `kept ${file}`));
  }));
