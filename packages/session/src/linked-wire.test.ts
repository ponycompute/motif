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
