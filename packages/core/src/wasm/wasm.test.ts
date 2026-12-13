import { afterEach, describe, expect, test } from "bun:test";
import path from "node:path";
import { rustSourceHash } from "../../scripts/rust-source-hash";
import {
  celToRgba,
  celToRgbaReference,
  isCelEmpty,
  isCelEmptyReference,
} from "../compose/cel-pixels";
import {
  composeFaintFrames,
  composeFaintFramesReference,
  type FaintFrame,
} from "../compose/faint-frames";
import { flattenFrame, flattenFrameReference } from "../compose/flatten";
import { base64ToBytes, bytesToBase64 } from "../serialize/base64";
import {
  base64ToBytesReference,
  bytesToBase64Reference,
} from "../serialize/base64-reference";
import { createSprite, type Sprite } from "../sprite/sprite";
import { MOTIF_CORE_WASM_SOURCE_HASH } from "./motif-core-wasm.generated";
import { coreWasm, setCoreWasmEnabled } from "./runtime";

afterEach(() => setCoreWasmEnabled(true));

/** Deterministic, so a failure names a seed that reproduces it. */
function random(seed: number): () => number {
  let state = seed >>> 0 || 1;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 0x100000000;
  };
}

const hex = (value: number) => Math.floor(value).toString(16).padStart(2, "0");

/** A sprite with opaque, translucent and transparent colours, hidden and faded layers, gaps. */
function randomSprite(seed: number, width: number, height: number): Sprite {
  const next = random(seed);
  const colors: string[] = [];
  const colorCount = 1 + Math.floor(next() * 30);
  for (let index = 0; index < colorCount; index++) {
    const alphaRoll = next();
    const rgb = `#${hex(next() * 256)}${hex(next() * 256)}${hex(next() * 256)}`;
    colors.push(
      alphaRoll < 0.6
        ? rgb
        : alphaRoll < 0.7
          ? `${rgb}00`
          : `${rgb}${hex(next() * 256)}`,
    );
  }
  const sprite = createSprite({
    id: "s",
    name: "s",
    width,
    height,
    palette: colors,
  });
  const layerCount = 1 + Math.floor(next() * 5);
  const frameCount = 1 + Math.floor(next() * 4);
  sprite.layers = [];
  for (let layer = 0; layer < layerCount; layer++) {
    const opacities = [1, 1, 1, 0.5, 0.25, 0.75, 0, 0.999];
    sprite.layers.push({
      id: `L${layer + 1}`,
      name: `Layer ${layer + 1}`,
      visible: next() > 0.15,
      opacity: opacities[Math.floor(next() * opacities.length)],
    });
  }
  sprite.frames = [];
  for (let frame = 0; frame < frameCount; frame++) {
    sprite.frames.push({ id: `F${frame + 1}`, durationMs: 100 });
  }
  for (const layer of sprite.layers) {
    for (const frame of sprite.frames) {
      if (next() < 0.15) {
        continue;
      }
      const fill = next();
      const pixels = new Uint8Array(width * height);
      for (let index = 0; index < pixels.length; index++) {
        pixels[index] =
          next() < fill ? Math.floor(next() * (colors.length + 1)) : 0;
      }
      sprite.cels.set(`${layer.id}:${frame.id}`, { pixels });
    }
  }
  return sprite;
}

describe("the Rust core", () => {
  test("loads here", () => {
    expect(coreWasm()).not.toBeNull();
  });

  test("was built from the Rust sources in this checkout", async () => {
    // Fails when packages/core/rust changed without `bun run build:wasm`.
    const rust = path.resolve(import.meta.dir, "../../rust");
    expect(MOTIF_CORE_WASM_SOURCE_HASH).toBe(await rustSourceHash(rust));
  });

  test("flattens every frame exactly as the TypeScript reference does", () => {
    for (let seed = 1; seed <= 300; seed++) {
      const sprite = randomSprite(seed, 1 + (seed % 23), 1 + (seed % 17));
      for (const frame of sprite.frames) {
        const fast = flattenFrame(sprite, frame.id);
        const reference = flattenFrameReference(sprite, frame.id);
        if (!Bun.deepEquals(fast, reference)) {
          throw new Error(`seed ${seed}, frame ${frame.id} differs`);
        }
      }
    }
  });

  test("handles a full-size sprite", () => {
    const sprite = randomSprite(7, 1024, 1024);
    expect(flattenFrame(sprite, "F1")).toEqual(
      flattenFrameReference(sprite, "F1"),
    );
  });

  test("still throws as the reference does on a pixel outside the palette", () => {
    const sprite = createSprite({
      id: "s",
      name: "s",
      width: 2,
      height: 2,
      palette: ["#ff0000"],
    });
    sprite.cels.set("L1:F1", { pixels: Uint8Array.from([0, 1, 9, 0]) });
    expect(() => flattenFrameReference(sprite, "F1")).toThrow(TypeError);
    expect(() => flattenFrame(sprite, "F1")).toThrow(TypeError);
  });

  test("notices palette edits made in place", () => {
    const sprite = randomSprite(3, 8, 8);
    const before = flattenFrame(sprite, "F1");
    sprite.palette.colors[1] = "#123456";
    sprite.palette.colors.push("#abcdef");
    expect(flattenFrame(sprite, "F1")).toEqual(
      flattenFrameReference(sprite, "F1"),
    );
    expect(before.length).toBe(256);
    sprite.palette.colors[1] = "not a colour";
    expect(() => flattenFrame(sprite, "F1")).toThrow(/not a colour/);
  });

  test("composes onion frames exactly as the reference does", () => {
    for (let seed = 1; seed <= 120; seed++) {
      const sprite = randomSprite(seed, 1 + (seed % 19), 1 + (seed % 13));
      const next = random(seed * 31);
      const frames: FaintFrame[] = sprite.frames.map((frame) => ({
        frameId: frame.id,
        weight: [0.4, 0.2, 1, 0.65, 0][Math.floor(next() * 5)],
        tint: next() < 0.5 ? null : [255, 64, 64],
      }));
      const fast = composeFaintFrames(sprite, frames, 0.6);
      const reference = composeFaintFramesReference(sprite, frames, 0.6);
      if (!Bun.deepEquals(fast, reference)) {
        throw new Error(`seed ${seed} differs`);
      }
    }
  });

  test("renders cels and finds empty ones as the reference does", () => {
    for (let seed = 1; seed <= 100; seed++) {
      const sprite = randomSprite(seed, 20 + seed, 10);
      for (const cel of sprite.cels.values()) {
        expect(celToRgba(sprite.palette, cel.pixels)).toEqual(
          celToRgbaReference(sprite.palette, cel.pixels),
        );
        expect(isCelEmpty(cel.pixels)).toBe(isCelEmptyReference(cel.pixels));
      }
    }
    const empty = new Uint8Array(4096);
    expect(isCelEmpty(empty)).toBe(true);
    expect(isCelEmpty(undefined)).toBe(true);
    empty[4095] = 1;
    expect(isCelEmpty(empty)).toBe(false);
  });

  test("encodes and decodes base64 as btoa and atob do", () => {
    const next = random(99);
    for (const length of [0, 1, 2, 3, 1023, 1024, 1025, 4096, 65_537]) {
      const bytes = Uint8Array.from({ length }, () => Math.floor(next() * 256));
      const text = bytesToBase64(bytes);
      expect(text).toBe(bytesToBase64Reference(bytes));
      expect(base64ToBytes(text)).toEqual(bytes);
    }
    const long = bytesToBase64Reference(new Uint8Array(3000).fill(7));
    // atob's leniency survives: whitespace and missing padding.
    const spaced = `${long.slice(0, 500)} \n${long.slice(500)}`;
    expect(base64ToBytes(spaced)).toEqual(base64ToBytesReference(spaced));
    const unpadded = bytesToBase64Reference(new Uint8Array(3001)).replace(
      /=+$/,
      "",
    );
    expect(base64ToBytes(unpadded)).toEqual(base64ToBytesReference(unpadded));
    // And so do its errors, and what it accepts that is not canonical.
    const outcome = (decode: (text: string) => Uint8Array, text: string) => {
      try {
        return [...decode(text)].join(",");
      } catch (error) {
        return `throws ${(error as Error).name}`;
      }
    };
    for (const text of [
      `${long}é`,
      `${long}!`,
      long.slice(1),
      long.slice(3),
      `${long.slice(0, -1)}B`,
      `=${long.slice(1)}`,
    ]) {
      expect(outcome(base64ToBytes, text)).toBe(
        outcome(base64ToBytesReference, text),
      );
    }
    expect(() => base64ToBytes(`${long}é`)).toThrow();
  });

  test("writes into a given buffer, and big palettes take the scalar lane", () => {
    const sprite = randomSprite(11, 40, 30);
    const into: Uint8ClampedArray = new Uint8ClampedArray(40 * 30 * 4).fill(9);
    expect(flattenFrame(sprite, "F1", into)).toBe(into);
    expect(into).toEqual(flattenFrameReference(sprite, "F1"));
    const short = new Uint8ClampedArray(8);
    expect(() => flattenFrame(sprite, "F1", short)).toThrow(RangeError);

    const big = createSprite({
      id: "b",
      name: "b",
      width: 33,
      height: 7,
      palette: Array.from(
        { length: 200 },
        (_, index) =>
          `#${hex(index)}${hex(255 - index)}40${index % 3 ? "ff" : "80"}`,
      ),
    });
    const next = random(5);
    big.cels.set("L1:F1", {
      pixels: Uint8Array.from({ length: 33 * 7 }, () =>
        Math.floor(next() * 201),
      ),
    });
    expect(flattenFrame(big, "F1")).toEqual(flattenFrameReference(big, "F1"));
    const pixels = (big.cels.get("L1:F1") as { pixels: Uint8Array }).pixels;
    const cel: Uint8ClampedArray = new Uint8ClampedArray(pixels.length * 4);
    expect(celToRgba(big.palette, pixels, cel)).toBe(cel);
    expect(cel).toEqual(celToRgbaReference(big.palette, pixels));
  });

  test("falls back to TypeScript when switched off", () => {
    setCoreWasmEnabled(false);
    expect(coreWasm()).toBeNull();
    const sprite = randomSprite(5, 16, 16);
    expect(flattenFrame(sprite, "F1")).toEqual(
      flattenFrameReference(sprite, "F1"),
    );
  });
});
