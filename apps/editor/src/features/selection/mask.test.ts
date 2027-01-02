import { describe, expect, test } from "bun:test";
import {
  invertSelection,
  isSelected,
  lassoSelection,
  selectionOutline,
  subtractSelections,
  unionSelections,
  wandSelection,
} from "./mask";

describe("lasso", () => {
  test("selects the inside of the loop and its outline", () => {
    const selection = lassoSelection(
      [
        { x: 1, y: 1 },
        { x: 6, y: 1 },
        { x: 6, y: 6 },
        { x: 1, y: 6 },
      ],
      8,
      8,
    );
    expect(selection?.rect).toEqual({ x: 1, y: 1, width: 6, height: 6 });
    expect(selection?.mask).toBeNull();
  });

  test("a triangle leaves out the far corner", () => {
    const selection = lassoSelection(
      [
        { x: 0, y: 0 },
        { x: 7, y: 0 },
        { x: 0, y: 7 },
      ],
      8,
      8,
    );
    expect(selection && isSelected(selection, { x: 1, y: 1 })).toBe(true);
    expect(selection && isSelected(selection, { x: 6, y: 6 })).toBe(false);
  });
});

describe("magic wand", () => {
  // biome-ignore format: rows of a cel
  const cel = Uint8Array.from([
    1, 1, 2, 2,
    1, 2, 2, 1,
    3, 3, 2, 1,
  ]);

  test("picks the touching pixels of the clicked colour", () => {
    const selection = wandSelection(cel, 4, 3, { x: 2, y: 0 });
    expect(selection?.rect).toEqual({ x: 1, y: 0, width: 3, height: 3 });
    expect(selection && isSelected(selection, { x: 3, y: 1 })).toBe(false);
    expect(selection && isSelected(selection, { x: 2, y: 2 })).toBe(true);
  });

  test("Shift adds to the selection", () => {
    const a = wandSelection(cel, 4, 3, { x: 0, y: 0 });
    const b = wandSelection(cel, 4, 3, { x: 3, y: 2 });
    const both = unionSelections(a, b, 4, 3);
    expect(both && isSelected(both, { x: 0, y: 1 })).toBe(true);
    expect(both && isSelected(both, { x: 3, y: 1 })).toBe(true);
    expect(both && isSelected(both, { x: 2, y: 0 })).toBe(false);
  });
});

test("the outline of one pixel is its four sides", () => {
  expect(
    selectionOutline({ rect: { x: 2, y: 3, width: 1, height: 1 }, mask: null }),
  ).toBe("M2 3h1M2 4h1M2 3v1M3 3v1");
});

describe("subtract and invert", () => {
  const box = (x: number, y: number, width: number, height: number) => ({
    rect: { x, y, width, height },
    mask: null,
  });

  test("taking a hole out of a box leaves the ring around it", () => {
    const ring = subtractSelections(box(0, 0, 4, 4), box(1, 1, 2, 2), 6, 6);
    expect(ring?.rect).toEqual({ x: 0, y: 0, width: 4, height: 4 });
    expect(ring && isSelected(ring, { x: 1, y: 1 })).toBe(false);
    expect(ring && isSelected(ring, { x: 3, y: 1 })).toBe(true);
  });

  test("taking off a side shrinks the box, which needs no mask", () => {
    expect(subtractSelections(box(0, 0, 4, 4), box(2, 0, 4, 6), 6, 6)).toEqual(
      box(0, 0, 2, 4),
    );
  });

  test("taking everything away, or away from nothing, leaves no selection", () => {
    expect(
      subtractSelections(box(1, 1, 2, 2), box(0, 0, 6, 6), 6, 6),
    ).toBeNull();
    expect(subtractSelections(null, box(0, 0, 2, 2), 6, 6)).toBeNull();
  });

  test("inverting twice gives the selection back", () => {
    const start = box(1, 2, 3, 2);
    const inverted = invertSelection(start, 6, 6);
    expect(inverted?.rect).toEqual({ x: 0, y: 0, width: 6, height: 6 });
    expect(inverted && isSelected(inverted, { x: 1, y: 2 })).toBe(false);
    expect(inverted && isSelected(inverted, { x: 0, y: 2 })).toBe(true);
    expect(invertSelection(inverted, 6, 6)).toEqual(start);
  });

  test("nothing and the whole canvas are each other's inverse", () => {
    expect(invertSelection(null, 6, 6)).toEqual(box(0, 0, 6, 6));
    expect(invertSelection(box(0, 0, 6, 6), 6, 6)).toBeNull();
  });
});
