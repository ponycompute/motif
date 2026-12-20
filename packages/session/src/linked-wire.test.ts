import { expect, test } from "bun:test";
import {
  applyOps,
  createSprite,
  deserializeSprite,
  revertPatches,
  serializeSprite,
} from "@motif/core";
import { applyWirePatches, toWirePatches } from "./protocol";

test("a client following wire patches keeps cels linked as the server does", () => {
  const server = createSprite({
    id: "s",
    name: "s",
    width: 2,
    height: 1,
    palette: ["#ff0000"],
  });
  applyOps(server, [{ type: "add_frame" }, { type: "add_frame" }]);
  const client = deserializeSprite(serializeSprite(server));

  const link = applyOps(server, [
    { type: "link_cels", layer: "L1", frames: ["F1", "F3"] },
  ]);
  applyWirePatches(client, toWirePatches(link));
  expect(client.cels.get("L1:F3")).toBe(client.cels.get("L1:F1"));

  const draw = applyOps(server, [
    {
      type: "set_pixels",
      target: { layer: "L1", frame: "F3" },
      pixels: [{ x: 0, y: 0, color: 1 }],
    },
  ]);
  applyWirePatches(client, toWirePatches(draw));
  expect(client.cels.get("L1:F1")?.pixels[0]).toBe(1);

  const undo = revertPatches(server, link).patches;
  applyWirePatches(client, toWirePatches(undo));
  expect(client.cels.get("L1:F3")).not.toBe(client.cels.get("L1:F1"));
  expect(serializeSprite(client)).toEqual(serializeSprite(server));
});

test("a client follows a switch to rgb, rgb drawing and its undo", () => {
  const server = createSprite({
    id: "s",
    name: "s",
    width: 2,
    height: 1,
    palette: ["#ff0000"],
  });
  applyOps(server, [
    {
      type: "set_pixels",
      target: { layer: "L1", frame: "F1" },
      pixels: [{ x: 0, y: 0, color: 1 }],
    },
  ]);
  const client = deserializeSprite(serializeSprite(server));
  const toRgb = applyOps(server, [{ type: "set_color_mode", mode: "rgb" }]);
  applyWirePatches(client, toWirePatches(toRgb));
  expect(client.colorMode).toBe("rgb");
  const draw = applyOps(server, [
    {
      type: "set_pixels",
      target: { layer: "L1", frame: "F1" },
      pixels: [{ x: 1, y: 0, color: 0xff804020 }],
    },
  ]);
  applyWirePatches(client, toWirePatches(draw));
  expect(client.cels.get("L1:F1")?.pixels).toEqual(
    server.cels.get("L1:F1")?.pixels,
  );
  expect(client.cels.get("L1:F1")?.pixels[1]).toBe(0xff804020);
  applyWirePatches(client, toWirePatches(revertPatches(server, draw).patches));
  applyWirePatches(client, toWirePatches(revertPatches(server, toRgb).patches));
  expect(client.colorMode).toBe("indexed");
  expect(client.cels.get("L1:F1")?.pixels).toEqual(Uint8Array.from([1, 0]));
});

test("a client follows tile edits on a tilemap layer and their undo", () => {
  const server = createSprite({
    id: "s",
    name: "s",
    width: 4,
    height: 2,
    palette: ["#ff0000"],
  });
  applyOps(server, [
    { type: "add_tileset", tileWidth: 2, tileHeight: 2 },
    { type: "add_layer", tileset: "T1" },
  ]);
  const client = deserializeSprite(
    JSON.parse(JSON.stringify(serializeSprite(server))),
  );
  const place = applyOps(server, [
    { type: "set_tile", tileset: "T1", pixels: [1, 0, 0, 1] },
    {
      type: "set_tiles",
      target: { layer: "L2", frame: "F1" },
      cells: [
        { column: 0, row: 0, tile: 1 },
        { column: 1, row: 0, tile: 1 },
      ],
    },
  ]);
  applyWirePatches(client, JSON.parse(JSON.stringify(toWirePatches(place))));
  const draw = applyOps(server, [
    {
      type: "set_pixels",
      target: { layer: "L2", frame: "F1" },
      pixels: [{ x: 1, y: 0, color: 1 }],
    },
  ]);
  applyWirePatches(client, JSON.parse(JSON.stringify(toWirePatches(draw))));
  expect(Array.from(client.cels.get("L2:F1")?.pixels ?? [])).toEqual([
    1, 1, 1, 1, 0, 1, 0, 1,
  ]);
  const undo = revertPatches(server, draw).patches;
  applyWirePatches(client, JSON.parse(JSON.stringify(toWirePatches(undo))));
  expect(serializeSprite(client)).toEqual(serializeSprite(server));
  expect(client.tilesets[0].tiles[1]).toEqual([1, 0, 0, 1]);
});
