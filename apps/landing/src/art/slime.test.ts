import { expect, test } from "bun:test";
import { IDLE_BOB, SLIME_SIZE, SLIME_STAGES, slimeRows } from "./slime";

test("every stage and idle frame is a full 32x32 grid", () => {
  for (const { id } of SLIME_STAGES) {
    for (const bob of IDLE_BOB) {
      const rows = slimeRows(id, bob);
      expect(rows).toHaveLength(SLIME_SIZE);
      for (const row of rows) {
        expect(row).toHaveLength(SLIME_SIZE);
      }
    }
  }
});

test("each stage adds to the drawing", () => {
  const filled = (rows: string[]) => rows.join("").replaceAll(".", "").length;
  expect(filled(slimeRows("outline"))).toBeLessThan(filled(slimeRows("body")));
  expect(slimeRows("details").join("")).toContain("4");
  expect(slimeRows("body").join("")).not.toContain("6");
  expect(slimeRows("shadow").join("")).toContain("7");
});
