import { expect, test } from "bun:test";
import { revertPatches } from "../history/revert";
import { applyOps } from "../history/transaction";
import { deserializeSprite, serializeSprite } from "../serialize/sprite-json";
import { getCel, type Sprite } from "../sprite/sprite";
import { testSprite } from "../test-support";

/** A 4x4 sprite with tileset T1 of 2x2 tiles and tilemap layer L2. */
function tilemapSprite(): Sprite {
  const sprite = testSprite(4, 4);
  applyOps(sprite, [
    { type: "add_tileset", name: "Ground", tileWidth: 2, tileHeight: 2 },
    { type: "add_layer", name: "Map", tileset: "T1" },
  ]);
  return sprite;
}

const MAP = { layer: "L2", frame: "F1" };

function pixels(sprite: Sprite, frame = "F1"): number[] {
  return Array.from(getCel(sprite, { layer: "L2", frame }).pixels);
}

test("a tilemap layer starts empty and placing tiles draws them", () => {
  const sprite = tilemapSprite();
  expect(sprite.tilesets).toEqual([
    {
      id: "T1",
      name: "Ground",
      tileWidth: 2,
      tileHeight: 2,
      tiles: [[0, 0, 0, 0]],
    },
  ]);
  expect(sprite.layers[1]).toMatchObject({ id: "L2", tileset: "T1" });
  expect(sprite.tilemaps["L2:F1"]).toEqual([0, 0, 0, 0]);
  applyOps(sprite, [
    { type: "set_tile", tileset: "T1", pixels: [1, 2, 3, 1] },
    {
      type: "set_tiles",
      target: MAP,
      cells: [
        { column: 0, row: 0, tile: 1 },
        { column: 1, row: 1, tile: 1 },
      ],
    },
  ]);
  expect(sprite.tilemaps["L2:F1"]).toEqual([1, 0, 0, 1]);
  expect(pixels(sprite)).toEqual([
    1, 2, 0, 0, 3, 1, 0, 0, 0, 0, 1, 2, 0, 0, 3, 1,
  ]);
});

test("editing a tile changes every place it is used, and undoes", () => {
  const sprite = tilemapSprite();
  applyOps(sprite, [
    { type: "set_tile", tileset: "T1", pixels: [1, 1, 1, 1] },
    {
      type: "set_tiles",
      target: MAP,
      cells: [
        { column: 0, row: 0, tile: 1 },
        { column: 1, row: 0, tile: 1 },
      ],
    },
  ]);
  const edit = applyOps(sprite, [
    { type: "set_tile", tileset: "T1", tile: 1, pixels: [2, 0, 0, 2] },
  ]);
  expect(pixels(sprite).slice(0, 8)).toEqual([2, 0, 2, 0, 0, 2, 0, 2]);
  revertPatches(sprite, edit);
  expect(pixels(sprite).slice(0, 8)).toEqual([1, 1, 1, 1, 1, 1, 1, 1]);
});

test("drawing on a tilemap layer edits the tiles under the brush", () => {
  const sprite = tilemapSprite();
  // On an empty cell, drawing starts a new tile.
  const first = applyOps(sprite, [
    { type: "set_pixels", target: MAP, pixels: [{ x: 1, y: 0, color: 2 }] },
  ]);
  expect(first[0].kind).toBe("structure");
  expect(sprite.tilesets[0].tiles).toEqual([
    [0, 0, 0, 0],
    [0, 2, 0, 0],
  ]);
  expect(sprite.tilemaps["L2:F1"]).toEqual([1, 0, 0, 0]);
  applyOps(sprite, [
    {
      type: "set_tiles",
      target: MAP,
      cells: [{ column: 1, row: 1, tile: 1 }],
    },
  ]);
  // Drawing on one copy of tile 1 shows on the other.
  applyOps(sprite, [
    { type: "set_pixels", target: MAP, pixels: [{ x: 2, y: 3, color: 3 }] },
  ]);
  expect(sprite.tilesets[0].tiles[1]).toEqual([0, 2, 3, 0]);
  expect(pixels(sprite)[1 * 4 + 0]).toBe(3);
  // Erasing on an empty cell does nothing.
  expect(
    applyOps(sprite, [
      { type: "set_pixels", target: MAP, pixels: [{ x: 3, y: 0, color: 0 }] },
    ]),
  ).toEqual([]);
});

test("new frames keep their tilemaps, linked or copied", () => {
  const sprite = tilemapSprite();
  applyOps(sprite, [
    { type: "set_tile", tileset: "T1", pixels: [1, 2, 3, 1] },
    {
      type: "set_tiles",
      target: MAP,
      cells: [{ column: 1, row: 0, tile: 1 }],
    },
    { type: "add_frame", copyOf: "F1" },
    { type: "add_frame", copyOf: "F1", linked: true },
  ]);
  expect(sprite.tilemaps["L2:F2"]).toEqual([0, 1, 0, 0]);
  expect(sprite.tilemaps["L2:F3"]).toEqual([0, 1, 0, 0]);
  expect(sprite.tilesets[0].tiles.length).toBe(2);
  // Placing on a linked cel places on both.
  applyOps(sprite, [
    {
      type: "set_tiles",
      target: { layer: "L2", frame: "F3" },
      cells: [{ column: 0, row: 1, tile: 1 }],
    },
  ]);
  expect(sprite.tilemaps["L2:F1"]).toEqual([0, 1, 1, 0]);
  expect(sprite.tilemaps["L2:F2"]).toEqual([0, 1, 0, 0]);
  expect(getCel(sprite, MAP)).toBe(
    getCel(sprite, { layer: "L2", frame: "F3" }),
  );
});

test("tilemaps survive save, colour mode changes and resizes", () => {
  const sprite = tilemapSprite();
  applyOps(sprite, [
    { type: "set_tile", tileset: "T1", pixels: [1, 2, 3, 1] },
    {
      type: "set_tiles",
      target: MAP,
      cells: [{ column: 0, row: 0, tile: 1 }],
    },
  ]);
  const copy = deserializeSprite(
    JSON.parse(JSON.stringify(serializeSprite(sprite))),
  );
  expect(copy.tilesets).toEqual(sprite.tilesets);
  expect(copy.tilemaps).toEqual(sprite.tilemaps);
  expect(copy.nextTilesetNumber).toBe(2);

  applyOps(sprite, [{ type: "set_color_mode", mode: "rgb" }]);
  const tile = sprite.tilesets[0].tiles[1];
  expect(tile[0]).toBe(getCel(sprite, MAP).pixels[0]);
  expect(tile[0]).toBeGreaterThan(255);

  // Moving the drawing by a whole tile keeps the tile; the grid is cut again.
  applyOps(sprite, [
    { type: "resize_canvas", width: 6, height: 4, anchor: "right" },
  ]);
  expect(sprite.tilemaps["L2:F1"]).toEqual([0, 1, 0, 0, 0, 0]);
  expect(sprite.tilesets[0].tiles.length).toBe(2);
});

test("removing a layer drops its grids; a used tileset cannot be removed", () => {
  const sprite = tilemapSprite();
  expect(() =>
    applyOps(sprite, [{ type: "remove_tileset", tileset: "T1" }]),
  ).toThrow(/layer "L2" uses tileset "T1"/);
  const removed = applyOps(sprite, [{ type: "remove_layer", layer: "L2" }]);
  expect(sprite.tilemaps).toEqual({});
  revertPatches(sprite, removed);
  expect(sprite.tilemaps["L2:F1"]).toEqual([0, 0, 0, 0]);
  applyOps(sprite, [
    { type: "remove_layer", layer: "L2" },
    { type: "remove_tileset", tileset: "T1" },
  ]);
  expect(sprite.tilesets).toEqual([]);
});

test("bad tile ops are refused", () => {
  const sprite = tilemapSprite();
  expect(() =>
    applyOps(sprite, [{ type: "add_tileset", tileWidth: 0, tileHeight: 8 }]),
  ).toThrow(/tileWidth must be a whole number/);
  expect(() =>
    applyOps(sprite, [{ type: "set_tile", tileset: "T1", pixels: [1] }]),
  ).toThrow(/needs 4 pixels/);
  expect(() =>
    applyOps(sprite, [
      { type: "set_tile", tileset: "T1", tile: 0, pixels: [1, 1, 1, 1] },
    ]),
  ).toThrow(/tile 0 is always empty/);
  expect(() =>
    applyOps(sprite, [
      {
        type: "set_tiles",
        target: MAP,
        cells: [{ column: 2, row: 0, tile: 0 }],
      },
    ]),
  ).toThrow(/off the 2x2 grid/);
  expect(() =>
    applyOps(sprite, [
      {
        type: "set_tiles",
        target: { layer: "L1", frame: "F1" },
        cells: [{ column: 0, row: 0, tile: 0 }],
      },
    ]),
  ).toThrow(/not a tilemap layer/);
  expect(() =>
    applyOps(sprite, [{ type: "add_layer", tileset: "T9" }]),
  ).toThrow(/no tileset "T9"/);
});

test("tiles can be placed flipped and turned, and drawing on one edits the tile", () => {
  const sprite = tilemapSprite();
  applyOps(sprite, [
    { type: "set_tile", tileset: "T1", pixels: [1, 2, 3, 0] },
    {
      type: "set_tiles",
      target: MAP,
      cells: [
        { column: 0, row: 0, tile: 1, flipX: true },
        { column: 1, row: 0, tile: 1, diagonal: true, flipX: true },
        { column: 0, row: 1, tile: 1, flipX: true, flipY: true },
      ],
    },
  ]);
  const cel = pixels(sprite);
  // Flipped x: [2,1 / 0,3].
  expect([cel[0], cel[1], cel[4], cel[5]]).toEqual([2, 1, 0, 3]);
  // A quarter turn clockwise: [3,1 / 0,2].
  expect([cel[2], cel[3], cel[6], cel[7]]).toEqual([3, 1, 0, 2]);
  // Half a turn: [0,3 / 2,1].
  expect([cel[8], cel[9], cel[12], cel[13]]).toEqual([0, 3, 2, 1]);
  expect(sprite.tilemaps["L2:F1"][0]).toBe(0x20000001);
  // Drawing on the flipped copy's top-left changes the tile's top-right.
  applyOps(sprite, [
    { type: "set_pixels", target: MAP, pixels: [{ x: 0, y: 0, color: 3 }] },
  ]);
  expect(sprite.tilesets[0].tiles[1]).toEqual([1, 3, 3, 0]);
});

test("cutting pixels into tiles finds flipped copies of known tiles", () => {
  const sprite = tilemapSprite();
  applyOps(sprite, [
    { type: "set_tile", tileset: "T1", pixels: [1, 2, 3, 0] },
    {
      type: "set_tiles",
      target: MAP,
      cells: [
        { column: 0, row: 0, tile: 1 },
        { column: 1, row: 1, tile: 1, flipY: true },
      ],
    },
    // A copied frame has no grid yet, so it is cut from its pixels.
    { type: "add_frame", copyOf: "F1" },
  ]);
  expect(sprite.tilemaps["L2:F2"]).toEqual([1, 0, 0, 0x40000001]);
  expect(sprite.tilesets[0].tiles.length).toBe(2);
  expect(() =>
    applyOps(sprite, [
      {
        type: "set_tiles",
        target: MAP,
        cells: [{ column: 0, row: 0, tile: 1, diagonal: true }],
      },
    ]),
  ).not.toThrow();
});
