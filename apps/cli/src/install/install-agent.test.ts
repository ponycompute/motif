import { expect, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  CURSOR_WORKSPACE_FOLDER,
  INSTALLED_LAUNCHER,
  installAgent,
  npxLauncher,
} from "./install-agent";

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

const options = (projectDirectory: string, codexHome: string) => ({
  projectDirectory,
  codexHome,
  launcher: npxLauncher("motif-cli"),
});

test("claude: project .mcp.json and the skill, keeping other servers", () =>
  withDirectories(async (project, codexHome) => {
    const config = path.join(project, ".mcp.json");
    await Bun.write(
      config,
      JSON.stringify({ mcpServers: { other: { command: "x" } }, extra: 1 }),
    );
    const first = await installAgent("claude", options(project, codexHome));
    expect(first.changed).toEqual([
      config,
      path.join(project, ".claude/skills/motif/SKILL.md"),
    ]);
    expect(JSON.parse(await readFile(config, "utf8"))).toEqual({
      mcpServers: {
        other: { command: "x" },
        motif: { command: "npx", args: ["-y", "motif-cli", "mcp"] },
      },
      extra: 1,
    });
    const skill = await readFile(
      path.join(project, ".claude/skills/motif/SKILL.md"),
      "utf8",
    );
    expect(skill).toStartWith("---\nname: motif\n");
    expect(skill).toContain("npx motif-cli export");

    const second = await installAgent("claude", options(project, codexHome));
    expect(second.changed).toEqual([]);
    expect(second.unchanged).toHaveLength(2);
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
    const config = path.join(project, ".mcp.json");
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
      projectDirectory: project,
      codexHome,
      launcher: INSTALLED_LAUNCHER,
    });
    const config = JSON.parse(
      await readFile(path.join(project, ".mcp.json"), "utf8"),
    );
    expect(config.mcpServers.motif).toEqual({
      command: "motif",
      args: ["mcp"],
    });
    const skill = await readFile(
      path.join(project, ".claude/skills/motif/SKILL.md"),
      "utf8",
    );
    expect(skill).toContain("`motif export`");
  }));
