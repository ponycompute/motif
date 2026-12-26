import { expect, test } from "bun:test";
import { scrollSideways } from "./wheel-scroll";

function wheel(deltaX: number, deltaY: number): number {
  const currentTarget = { scrollLeft: 10 };
  scrollSideways({ deltaX, deltaY, currentTarget });
  return currentTarget.scrollLeft;
}

test("a mouse wheel moves a sideways bar", () => {
  expect(wheel(0, 40)).toBe(50);
});

test("a sideways swipe is left to the browser", () => {
  expect(wheel(40, 5)).toBe(10);
});
