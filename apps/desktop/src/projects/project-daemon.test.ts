import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { connectProject } from "./project-daemon";

let projectDirectory = "";

beforeEach(async () => {
  projectDirectory = await mkdtemp(
    path.join(tmpdir(), "motif-desktop-project-"),
  );
});

afterEach(async () => {
  await rm(projectDirectory, { recursive: true, force: true });
});

const connect = () =>
  connectProject({
    projectDirectory,
    editorDirectory: projectDirectory,
    port: 0,
    log: () => {},
  });

test("starts and owns a daemon when the project has none, and reuses a running one", async () => {
  const first = await connect();
  try {
    expect(first.owned).toBe(true);
    expect(first.editorUrl).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/\?token=/);

    const second = await connect();
    expect(second.owned).toBe(false);
    expect(second.editorUrl).toBe(first.editorUrl);
    await second.close();

    const health = await fetch(new URL("/health", first.editorUrl));
    expect(((await health.json()) as { name: string }).name).toBe("motif");
  } finally {
    await first.close();
  }
  await first.close();
  const afterClose = await connect();
  expect(afterClose.owned).toBe(true);
  await afterClose.close();
});
