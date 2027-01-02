import { expect, test } from "bun:test";
import { applyOps } from "../history/transaction";
import type { PixelOp } from "../ops/op";
import { rows, TARGET, testSprite } from "../test-support";

function outlined(
  grid: string[],
  op: Partial<Extract<PixelOp, { type: "outline" }>>,
  clip?: { x: number; y: number; width: number; height: number },
): string[] {
  const sprite = testSprite(grid[0].length, grid.length);
  const pixels = grid.flatMap((row, y) =>
    [...row].map((cell, x) => ({ x, y, color: cell === "." ? 0 : +cell })),
  );
  applyOps(sprite, [{ type: "set_pixels", target: TARGET, pixels }]);
  applyOps(sprite, [{ type: "outline", target: TARGET, color: 2, ...op }], {
    clip,
  });
  return rows(sprite);
}

const DIAMOND = [".....", "..1..", ".111.", "..1..", "....."];

test("an outside outline goes around the shape, one pixel thick", () => {
  expect(outlined(DIAMOND, {})).toEqual([
    "..2..",
    ".212.",
    "21112",
    ".212.",
    "..2..",
  ]);
});

test("with corners it also covers pixels that touch diagonally", () => {
  expect(outlined(DIAMOND, { corners: true })).toEqual([
    ".222.",
    "22122",
    "21112",
    "22122",
    ".222.",
  ]);
});

test("an inside outline recolours the edge, and holes and the canvas edge count", () => {
  expect(
    outlined(["11111", "11111", "11111", "11111"], { placement: "inside" }),
  ).toEqual(["22222", "21112", "21112", "22222"]);
  expect(
    outlined(["11111", "11111", "11.11", "11111", "11111"], {
      placement: "inside",
    }),
  ).toEqual(["22222", "21212", "22.22", "21212", "22222"]);
});

test("a region says what is outlined, and a clip where anything may change", () => {
  const two = [".....", ".1.1.", "....."];
  const rect = { x: 0, y: 0, width: 2, height: 3 };
  expect(outlined(two, { rect })).toEqual([".2...", "2121.", ".2..."]);
  expect(outlined(two, {}, rect)).toEqual([".2...", "21.1.", ".2..."]);
});
