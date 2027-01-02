import { expect, test } from "bun:test";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createSprite } from "@motif/core";
import { createMotifMcpServer } from "@motif/mcp";
import { createSession } from "@motif/session";
import { Glob } from "bun";
import { INSTALLED_LAUNCHER, npxLauncher } from "./launcher";
import { SKILL_FILES, skillFor } from "./skills";

const SKILLS_DIRECTORY = path.resolve(import.meta.dir, "../../../../skills");

async function connect(): Promise<Client> {
  const session = createSession({
    sprite: createSprite({
      id: "s",
      name: "test",
      width: 16,
      height: 16,
      palette: ["#5b3a29", "#5aa02c", "#9be15d", "#7a5236"],
    }),
  });
  const server = createMotifMcpServer({
    session,
    documents: {
      list: () => [],
      activeId: () => "D1",
      open: () => "D2",
      switchTo: () => {},
    },
    actor: () => ({ kind: "agent", id: "agent:test", name: "Test agent" }),
    files: {
      write: async (relativePath) => relativePath,
      read: async () => new Uint8Array(),
    },
  });
  const client = new Client({ name: "test", version: "0" });
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  await Promise.all([
    server.connect(serverTransport),
    client.connect(clientTransport),
  ]);
  return client;
}

test("every file under skills/ is installed", async () => {
  const onDisk = await Array.fromAsync(new Glob("**/*").scan(SKILLS_DIRECTORY));
  expect(Object.keys(SKILL_FILES).sort()).toEqual(onDisk.sort());
});

test("skills follow the Agent Skills format", () => {
  const skills = Object.entries(SKILL_FILES).filter(([file]) =>
    file.endsWith("/SKILL.md"),
  );
  expect(skills).toHaveLength(2);
  for (const [file, content] of skills) {
    const frontmatter = /^---\n([\s\S]*?)\n---\n/.exec(content)?.[1] ?? "";
    const fields = Bun.YAML.parse(frontmatter) as Record<string, string>;
    const directory = path.dirname(file);
    expect(fields.name).toBe(directory);
    expect(fields.description.length).toBeLessThanOrEqual(1024);
    expect(content.split("\n").length).toBeLessThan(500);

    // References load only when the skill links to them, and links have to resolve.
    const linked = [...content.matchAll(/\]\((?!https?:)([^)]+)\)/g)].map(
      ([, target]) => path.join(directory, target),
    );
    const references = Object.keys(SKILL_FILES).filter((other) =>
      other.startsWith(`${directory}/references/`),
    );
    expect(linked.sort()).toEqual(references.sort());
  }
});

test("skills name only tools the MCP server has", async () => {
  const client = await connect();
  const { tools } = await client.listTools();
  const known = new Set(tools.map((tool) => tool.name));
  // The tools' own names for steps and tags inside their arguments.
  const actionTypes = new Set([
    "set_tile",
    "set_duration",
    "set_tag",
    "merge_down",
    "merge_group",
  ]);
  for (const [file, content] of Object.entries(SKILL_FILES)) {
    const named = [
      ...content.matchAll(/`(?:motif:)?([a-z]+(?:_[a-z]+)+)`/g),
    ].map(([, name]) => name);
    expect({
      file,
      unknown: named.filter(
        (name) => !known.has(name) && !actionTypes.has(name),
      ),
    }).toEqual({ file, unknown: [] });
  }
});

test.each([
  ["motif/references/animation.md", "edit_frames"],
  ["motif/references/tilesets.md", "edit_tilesets"],
])("the example call in %s works", async (file, tool) => {
  const client = await connect();
  const example = /```json\n([\s\S]*?)```/.exec(SKILL_FILES[file])?.[1] ?? "";
  const result = await client.callTool({
    name: tool,
    arguments: JSON.parse(example),
  });
  expect(result.isError).toBeFalsy();
});

test("commands are written the way the user runs Motif", () => {
  const content =
    "Run `motif export` or\nmotif restore in.png\nThe `motif` server and motif files.";
  expect(skillFor(content, INSTALLED_LAUNCHER)).toBe(content);
  expect(skillFor(content, npxLauncher("motif-cli"))).toBe(
    "Run `npx motif-cli export` or\nnpx motif-cli restore in.png\nThe `motif` server and motif files.",
  );
});
