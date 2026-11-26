import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createRecentProjects, displayPath } from "./recent-projects";

let directory = "";
let file = "";

beforeEach(async () => {
  directory = await mkdtemp(path.join(tmpdir(), "motif-recent-"));
  file = path.join(directory, "user-data", "recent-projects.json");
});

afterEach(async () => {
  await rm(directory, { recursive: true, force: true });
});

test("starts empty when there is no file yet", async () => {
  const recent = createRecentProjects(file);
  expect(await recent.list()).toEqual([]);
  expect(await recent.mostRecentExisting()).toBeNull();
});

test("keeps the most recent project first, without duplicates", async () => {
  const recent = createRecentProjects(file);
  await recent.add("/games/a");
  await recent.add("/games/b");
  await recent.add("/games/a/");
  expect(await recent.list()).toEqual(["/games/a", "/games/b"]);
  expect(await createRecentProjects(file).list()).toEqual([
    "/games/a",
    "/games/b",
  ]);
});

test("keeps at most ten projects", async () => {
  const recent = createRecentProjects(file);
  for (let index = 0; index < 12; index += 1) {
    await recent.add(`/games/${index}`);
  }
  const projects = await recent.list();
  expect(projects).toHaveLength(10);
  expect(projects[0]).toBe("/games/11");
  expect(projects).not.toContain("/games/1");
});

test("does not lose entries added at the same time", async () => {
  const recent = createRecentProjects(file);
  await Promise.all(["/games/a", "/games/b", "/games/c"].map(recent.add));
  expect((await recent.list()).sort()).toEqual([
    "/games/a",
    "/games/b",
    "/games/c",
  ]);
});

test("removes and clears entries", async () => {
  const recent = createRecentProjects(file);
  await recent.add("/games/a");
  await recent.add("/games/b");
  expect(await recent.remove("/games/b")).toEqual(["/games/a"]);
  expect(await recent.clear()).toEqual([]);
  expect(JSON.parse(await readFile(file, "utf8"))).toEqual({ projects: [] });
});

test("skips projects whose folder is gone when picking one to reopen", async () => {
  const kept = path.join(directory, "kept");
  await mkdir(kept);
  const recent = createRecentProjects(file);
  await recent.add(kept);
  await recent.add(path.join(directory, "deleted"));
  expect(await recent.mostRecentExisting()).toBe(kept);
});

test("treats a damaged file as an empty list", async () => {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, "{ not json");
  const recent = createRecentProjects(file);
  expect(await recent.list()).toEqual([]);
  expect(await recent.add("/games/a")).toEqual(["/games/a"]);
});

test("shortens the home directory to ~", () => {
  expect(displayPath("/Users/sam/games/slime", "/Users/sam")).toBe(
    "~/games/slime",
  );
  expect(displayPath("/Users/sam", "/Users/sam")).toBe("~");
  expect(displayPath("/Users/samuel/games", "/Users/sam")).toBe(
    "/Users/samuel/games",
  );
});
