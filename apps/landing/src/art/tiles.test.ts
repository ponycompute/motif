import { expect, test } from "bun:test";
import { GROUND_COLORS, GROUND_TILES, SOIL_TILE, TILE_SIZE } from "./tiles";

test("every tile is a full grid of colours the palette has", () => {
  for (const rows of [...GROUND_TILES, SOIL_TILE]) {
    expect(rows).toHaveLength(TILE_SIZE);
    for (const row of rows) {
      expect(row).toHaveLength(TILE_SIZE);
      for (const cell of row) {
        expect(GROUND_COLORS[Number(cell) - 1]).toBeDefined();
      }
    }
  }
});
