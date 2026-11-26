import { describe, expect, test } from "bun:test";
import {
  commandLine,
  INSTALLED_LAUNCHER,
  launcherFor,
  mcpServerEntry,
  npxLauncher,
} from "./launcher";

const from = (scriptPath: string, env: Record<string, string> = {}) =>
  launcherFor({ scriptPath, env, packageName: "motif-cli" });

describe("launcherFor", () => {
  test("an installed copy is started as motif", () => {
    expect(from("/Users/me/.nvm/versions/node/v22/bin/motif")).toEqual(
      INSTALLED_LAUNCHER,
    );
    expect(from("/usr/local/lib/node_modules/motif-cli/main.js")).toEqual(
      INSTALLED_LAUNCHER,
    );
  });

  test("a run from a package runner is started through npx again", () => {
    const npx = npxLauncher("motif-cli");
    expect(from("/Users/me/.npm/_npx/0a1b2c/node_modules/.bin/motif")).toEqual(
      npx,
    );
    expect(
      from("/Users/me/Library/Caches/pnpm/dlx/abc/node_modules/.bin/motif"),
    ).toEqual(npx);
    expect(
      from("/private/tmp/bunx-501-motif-cli@latest/node_modules/.bin/motif"),
    ).toEqual(npx);
    expect(from("/anywhere/motif", { npm_command: "exec" })).toEqual(npx);
  });
});

test("commandLine and mcpServerEntry", () => {
  expect(commandLine(INSTALLED_LAUNCHER, "export")).toBe("motif export");
  expect(commandLine(npxLauncher("motif-cli"), "export")).toBe(
    "npx motif-cli export",
  );
  expect(mcpServerEntry(npxLauncher("motif-cli"), ["--project", "x"])).toEqual({
    command: "npx",
    args: ["-y", "motif-cli", "mcp", "--project", "x"],
  });
  expect(mcpServerEntry(INSTALLED_LAUNCHER)).toEqual({
    command: "motif",
    args: ["mcp"],
  });
});
