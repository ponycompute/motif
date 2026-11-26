import { expect, test } from "bun:test";
import path from "node:path";
import { readSmokeOptions } from "./smoke-options";

test("is off unless MOTIF_DESKTOP_SMOKE is 1", () => {
  expect(readSmokeOptions({})).toBeNull();
  expect(
    readSmokeOptions({ MOTIF_DESKTOP_SMOKE: "0", MOTIF_DESKTOP_PROJECT: "/p" }),
  ).toBeNull();
});

test("needs a project folder", () => {
  expect(() => readSmokeOptions({ MOTIF_DESKTOP_SMOKE: "1" })).toThrow(
    "MOTIF_DESKTOP_PROJECT",
  );
  expect(
    readSmokeOptions({
      MOTIF_DESKTOP_SMOKE: "1",
      MOTIF_DESKTOP_PROJECT: "games/slime",
    }),
  ).toEqual({ projectDirectory: path.resolve("games/slime") });
});
