/**
 * Before/after timings for the paths moved to the Rust core, on the same inputs.
 * "before" is the TypeScript the paths ran before (kept as the *Reference functions, and the
 * timeline's old loops); "after" is what @motif/core runs now.
 *
 *   bun packages/core/bench/core-paths.bench.ts            # JavaScriptCore (Bun)
 *   bun build packages/core/bench/core-paths.bench.ts --target node --outfile /tmp/bench.mjs \
 *     && node /tmp/bench.mjs                                # V8, the engine inside Electron
 */
import {
  celToRgba,
  celToRgbaReference,
  isCelEmpty,
  isCelEmptyReference,
} from "../src/compose/cel-pixels";
import {
  composeFaintFrames,
  composeFaintFramesReference,
  type FaintFrame,
} from "../src/compose/faint-frames";
import { flattenFrame, flattenFrameReference } from "../src/compose/flatten";
import { bytesToBase64Reference } from "../src/serialize/base64-reference";
import { serializeSprite } from "../src/serialize/sprite-json";
import {
  type CelKey,
  createSprite,
  DEFAULT_PALETTE,
  type Sprite,
} from "../src/sprite/sprite";
import { coreWasm } from "../src/wasm/runtime";

if (!coreWasm()) {
  throw new Error("The Rust core did not load; nothing to compare.");
}

function random(seed: number): () => number {
  let state = seed;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 0x100000000;
  };
}

/**
 * 4 layers x 16 frames of pixel art: an opaque background, then layers covering about 40%,
 * 20% and 10%, drawn in runs as strokes are. "translucent" fades the top layer to 50% and
 * gives a few palette colours partial alpha, which sends those pixels down the float blend.
 */
function fixture(size: number, translucent: boolean): Sprite {
  const palette = [...DEFAULT_PALETTE];
  if (translucent) {
    palette[3] = "#4a4a4a80";
    palette[9] = "#3fa7d6c0";
  }
  const sprite = createSprite({
    id: "bench",
    name: "bench",
    width: size,
    height: size,
    palette,
  });
  const next = random(size * 7 + (translucent ? 1 : 0));
  const coverage = [1, 0.4, 0.2, 0.1];
  sprite.layers = coverage.map((_, index) => ({
    id: `L${index + 1}`,
    name: `Layer ${index + 1}`,
    visible: true,
    opacity: translucent && index === 3 ? 0.5 : 1,
  }));
  sprite.frames = Array.from({ length: 16 }, (_, index) => ({
    id: `F${index + 1}`,
    durationMs: 100,
  }));
  for (const [layerIndex, layer] of sprite.layers.entries()) {
    for (const frame of sprite.frames) {
      const pixels = new Uint8Array(size * size);
      let index = 0;
      while (index < pixels.length) {
        const run = 1 + Math.floor(next() * 24);
        const color =
          next() < coverage[layerIndex]
            ? 1 + Math.floor(next() * palette.length)
            : 0;
        pixels.fill(color, index, Math.min(index + run, pixels.length));
        index += run;
      }
      sprite.cels.set(`${layer.id}:${frame.id}` as CelKey, { pixels });
    }
  }
  return sprite;
}

/** Median milliseconds per call, over several timed batches after a warm-up. */
function time(run: () => unknown, budgetMs = 400): number {
  const warmEnd = performance.now() + budgetMs / 4;
  let calls = 0;
  while (performance.now() < warmEnd || calls < 3) {
    run();
    calls++;
  }
  const perBatch = Math.max(
    1,
    Math.round(calls / ((budgetMs / 4) * (1 / budgetMs) * 10)),
  );
  const samples: number[] = [];
  const end = performance.now() + budgetMs;
  while (performance.now() < end || samples.length < 5) {
    const start = performance.now();
    for (let index = 0; index < perBatch; index++) {
      run();
    }
    samples.push((performance.now() - start) / perBatch);
  }
  samples.sort((a, b) => a - b);
  return samples[Math.floor(samples.length / 2)];
}

function serializeBefore(sprite: Sprite) {
  const json = serializeSprite({ ...sprite, cels: new Map() });
  for (const [key, cel] of sprite.cels) {
    json.cels[key] = bytesToBase64Reference(cel.pixels);
  }
  return json;
}

function same(a: ArrayLike<number> | null, b: ArrayLike<number> | null) {
  if (!a || !b || a.length !== b.length) {
    return a === b;
  }
  for (let index = 0; index < a.length; index++) {
    if (a[index] !== b[index]) {
      return false;
    }
  }
  return true;
}

interface Row {
  path: string;
  before: number;
  after: number;
}

const rows: Row[] = [];
function measure(
  path: string,
  before: () => unknown,
  after: () => unknown,
  check: () => boolean,
): void {
  if (!check()) {
    throw new Error(`${path}: after differs from before`);
  }
  rows.push({ path, before: time(before), after: time(after) });
}

for (const size of [256, 1024]) {
  for (const translucent of [false, true]) {
    const sprite = fixture(size, translucent);
    const label = `${size}² ${translucent ? "translucent" : "opaque"}`;
    const cels = [...sprite.cels.values()];
    const onion: FaintFrame[] = [
      { frameId: "F6", weight: 0.2, tint: [255, 64, 64] },
      { frameId: "F7", weight: 0.4, tint: [255, 64, 64] },
      { frameId: "F9", weight: 0.4, tint: [64, 128, 255] },
      { frameId: "F10", weight: 0.2, tint: [64, 128, 255] },
    ];
    const stroke = Array.from({ length: 200 }, (_, index) => ({
      x: index % size,
      y: (index * 3) % size,
      color: 5,
    }));
    const withStroke = (): Sprite => {
      const pixels = (
        sprite.cels.get("L2:F8") as { pixels: Uint8Array }
      ).pixels.slice();
      for (const pixel of stroke) {
        pixels[pixel.y * size + pixel.x] = pixel.color;
      }
      return { ...sprite, cels: new Map(sprite.cels).set("L2:F8", { pixels }) };
    };
    const empties = Array.from(
      { length: 64 },
      () => new Uint8Array(size * size),
    );

    // As the editor calls them: into a fresh ImageData-sized buffer, as createImageData gives.
    const image = () => new Uint8ClampedArray(size * size * 4);
    measure(
      `flattenFrame (new array), ${label}`,
      () => flattenFrameReference(sprite, "F8"),
      () => flattenFrame(sprite, "F8"),
      () =>
        same(flattenFrame(sprite, "F8"), flattenFrameReference(sprite, "F8")),
    );
    measure(
      `canvas redraw (drawFrame), ${label}`,
      () => image().set(flattenFrameReference(sprite, "F8")),
      () => flattenFrame(sprite, "F8", image()),
      () =>
        same(
          flattenFrame(sprite, "F8", image()),
          flattenFrameReference(sprite, "F8"),
        ),
    );
    measure(
      `stroke move (overlay + redraw), ${label}`,
      () => image().set(flattenFrameReference(withStroke(), "F8")),
      () => flattenFrame(withStroke(), "F8", image()),
      () =>
        same(
          flattenFrame(withStroke(), "F8"),
          flattenFrameReference(withStroke(), "F8"),
        ),
    );
    measure(
      `onion, 4 frames, ${label}`,
      () => composeFaintFramesReference(sprite, onion, 0.6),
      () => composeFaintFrames(sprite, onion, 0.6),
      () =>
        same(
          composeFaintFrames(sprite, onion, 0.6),
          composeFaintFramesReference(sprite, onion, 0.6),
        ),
    );
    measure(
      `64 cel thumbnails, ${label}`,
      () =>
        cels.map((cel) =>
          image().set(celToRgbaReference(sprite.palette, cel.pixels)),
        ),
      () => cels.map((cel) => celToRgba(sprite.palette, cel.pixels, image())),
      () =>
        cels.every((cel) =>
          same(
            celToRgba(sprite.palette, cel.pixels, image()),
            celToRgbaReference(sprite.palette, cel.pixels),
          ),
        ),
    );
    if (!translucent) {
      measure(
        `isEmptyCel x 64 empty cels, ${size}²`,
        () => empties.every(isCelEmptyReference),
        () => empties.every(isCelEmpty),
        () => empties.every(isCelEmpty) === true,
      );
      measure(
        `autosave serializeSprite, ${size}²`,
        () => serializeBefore(sprite),
        () => serializeSprite(sprite),
        () =>
          JSON.stringify(serializeSprite(sprite)) ===
          JSON.stringify(serializeBefore(sprite)),
      );
      measure(
        `autosave serializeSprite + JSON.stringify, ${size}²`,
        () => JSON.stringify(serializeBefore(sprite)),
        () => JSON.stringify(serializeSprite(sprite)),
        () => true,
      );
    }
  }
}

const engine =
  typeof Bun === "undefined"
    ? `Node ${process.versions.node} (V8)`
    : `Bun ${Bun.version} (JavaScriptCore)`;
console.log(`\n${engine}\n`);
console.log("| path | before (ms) | after (ms) | speedup |");
console.log("| --- | ---: | ---: | ---: |");
for (const { path, before, after } of rows) {
  console.log(
    `| ${path} | ${before.toFixed(3)} | ${after.toFixed(3)} | ${(before / after).toFixed(1)}x |`,
  );
}
