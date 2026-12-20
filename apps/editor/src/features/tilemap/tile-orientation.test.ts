import { expect, test } from "bun:test";
import { TILE_FLIP_DIAGONAL, TILE_FLIP_X, TILE_FLIP_Y } from "@motif/core";
import { flipShownX, flipShownY, turnShown } from "./tile-orientation";

test("a quarter turn clockwise is diagonal + x, and four make a whole turn", () => {
  const quarter = turnShown(0);
  expect(quarter).toBe((TILE_FLIP_DIAGONAL | TILE_FLIP_X) >>> 0);
  expect(turnShown(quarter)).toBe(TILE_FLIP_X | TILE_FLIP_Y);
  expect(turnShown(turnShown(turnShown(quarter)))).toBe(0);
});

test("flips toggle", () => {
  expect(flipShownX(0)).toBe(TILE_FLIP_X);
  expect(flipShownX(flipShownX(0))).toBe(0);
  expect(flipShownY(flipShownX(0))).toBe(TILE_FLIP_X | TILE_FLIP_Y);
});
