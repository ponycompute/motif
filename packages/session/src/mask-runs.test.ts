import { expect, test } from "bun:test";
import { decodeSelection, encodeMask } from "./mask-runs";

const rect = { x: 2, y: 1, width: 3, height: 2 };

test("a mask survives being sent, whichever value it starts with", () => {
  for (const pixels of [
    [1, 1, 0, 0, 1, 0],
    [0, 1, 1, 1, 0, 1],
  ]) {
    const mask = Uint8Array.from(pixels);
    expect(decodeSelection(rect, encodeMask(mask))).toEqual({ ...rect, mask });
  }
});

test("a mask that does not fit its box is refused", () => {
  expect(() => decodeSelection(rect, [1, 2])).toThrow("does not fit");
});
