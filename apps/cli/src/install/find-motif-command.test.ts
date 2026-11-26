import { expect, test } from "bun:test";
import { findMotifCommand } from "./find-motif-command";

test("finds the path and version among whatever the shell prints", async () => {
  const found = await findMotifCommand(async () =>
    [
      "Welcome back!",
      "/Users/me/.nvm/versions/node/v22.17.0/bin/motif",
      "0.1.0",
      "",
    ].join("\n"),
  );
  expect(found).toEqual({
    path: "/Users/me/.nvm/versions/node/v22.17.0/bin/motif",
    version: "0.1.0",
  });
});

test("null when the shell has no motif", async () => {
  expect(await findMotifCommand(async () => "motif not found\n")).toBeNull();
  expect(await findMotifCommand(async () => "")).toBeNull();
});
