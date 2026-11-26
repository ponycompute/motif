import { expect, test } from "bun:test";
import { lzwEncode } from "./lzw";
import { lzwDecode } from "./test-decoder";

function random(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value ^= value + Math.imul(value ^ (value >>> 7), 61 | value);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function roundTrip(indices: Uint8Array, minCodeSize: number): number {
  const { indices: decoded, clearCodes } = lzwDecode(
    lzwEncode(indices, minCodeSize),
    minCodeSize,
    indices.length,
  );
  expect(decoded).toEqual(indices);
  return clearCodes;
}

test("lzwEncode round-trips every length through the code-size boundaries", () => {
  const next = random(1);
  for (const minCodeSize of [2, 3, 8]) {
    const alphabet = 1 << minCodeSize;
    for (let length = 1; length <= 1200; length++) {
      const indices = Uint8Array.from({ length }, () =>
        Math.floor(next() * alphabet),
      );
      roundTrip(indices, minCodeSize);
    }
  }
});

test("lzwEncode round-trips long runs of one index", () => {
  for (const length of [1, 2, 3, 4, 100, 5000, 200_000]) {
    roundTrip(new Uint8Array(length).fill(3), 2);
  }
});

test("lzwEncode clears and restarts the table once 4096 codes are used", () => {
  const next = random(2);
  for (const minCodeSize of [2, 5, 8]) {
    const indices = Uint8Array.from({ length: 300_000 }, () =>
      Math.floor(next() * (1 << minCodeSize)),
    );
    expect(roundTrip(indices, minCodeSize)).toBeGreaterThan(5);
  }
});
