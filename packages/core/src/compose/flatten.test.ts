import { describe, expect, test } from "bun:test";
import { applyOps } from "../history/transaction";
import { createSprite } from "../sprite/sprite";
import { flattenFrame } from "./flatten";

describe("flattenFrame", () => {
  test("maps indices through the palette and honours layer visibility and opacity", () => {
    const sprite = createSprite({
      id: "s",
      name: "s",
      width: 2,
      height: 1,
      palette: ["#ff0000", "#0000ff"],
    });
    const target = { layer: "L1", frame: "F1" };
    applyOps(sprite, [
      { type: "set_pixels", target, pixels: [{ x: 0, y: 0, color: 1 }] },
    ]);
    expect([...flattenFrame(sprite, "F1")]).toEqual([
      255, 0, 0, 255, 0, 0, 0, 0,
    ]);

    sprite.layers.push({
      id: "L2",
      name: "Layer 2",
      visible: true,
      opacity: 0.5,
    });
    sprite.cels.set("L2:F1", { pixels: Uint8Array.from([2, 2]) });
    expect([...flattenFrame(sprite, "F1")]).toEqual([
      128, 0, 128, 255, 0, 0, 255, 128,
    ]);

    sprite.layers[1].visible = false;
    expect([...flattenFrame(sprite, "F1")]).toEqual([
      255, 0, 0, 255, 0, 0, 0, 0,
    ]);
  });

  test("rejects an unknown frame", () => {
    const sprite = createSprite({
      id: "s",
      name: "s",
      width: 1,
      height: 1,
      palette: [],
    });
    expect(() => flattenFrame(sprite, "F2")).toThrow(/No frame "F2"/);
  });
});
