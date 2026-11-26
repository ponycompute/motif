import type { PixelGrid } from "./ops/op";
import {
  type CelTarget,
  createSprite,
  getCel,
  type Sprite,
} from "./sprite/sprite";
import { encodeRows } from "./text-grid/encode";

export const TARGET: CelTarget = { layer: "L1", frame: "F1" };

export function testSprite(width = 8, height = 8): Sprite {
  return createSprite({
    id: "test",
    name: "Test",
    width,
    height,
    palette: ["#1a1c2c", "#b13e53", "#ffcd75"],
  });
}

/** The sprite's only cel as compact text rows, for readable assertions. */
export function rows(sprite: Sprite): string[] {
  const grid: PixelGrid = {
    width: sprite.width,
    height: sprite.height,
    pixels: getCel(sprite, TARGET).pixels,
  };
  return encodeRows(grid, "compact");
}
