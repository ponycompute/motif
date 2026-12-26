import { expect, test } from "bun:test";
import { ensureMotifCommand } from "./ensure-command";

const COMMAND = { path: "/usr/local/bin/motif", version: "1.0.0" };

test("a motif command that is already there is left alone", async () => {
  const installed = await ensureMotifCommand(
    async () => {
      throw new Error("should not install");
    },
    undefined,
    async () => COMMAND,
  );
  expect(installed).toBeNull();
});

test("installs a missing command and says where", async () => {
  let there = false;
  const steps: string[] = [];
  const installed = await ensureMotifCommand(
    async () => {
      there = true;
      return COMMAND.path;
    },
    (step) => steps.push(step.kind),
    async () => (there ? COMMAND : null),
  );
  expect(installed).toBe(COMMAND.path);
  expect(steps).toEqual(["note", "note", "done"]);
});

test("says so when the shell still does not find the command", async () => {
  await expect(
    ensureMotifCommand(
      async () => COMMAND.path,
      undefined,
      async () => null,
    ),
  ).rejects.toThrow("Add /usr/local/bin to your PATH");
});
