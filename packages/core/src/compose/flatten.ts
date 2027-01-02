import { MotifError } from "../errors";
import { parseHexColor } from "../palette/color";
import { packPalette } from "../palette/packed";
import {
  celKey,
  compositesSeparately,
  type Layer,
  type Sprite,
} from "../sprite/sprite";
import {
  type CoreWasm,
  coreWasm,
  reserveRegions,
  trimScratch,
} from "../wasm/runtime";
import { blendImage } from "./blend";

export interface FlattenOptions {
  /** Draw reference layers too, as the editor canvas does. Exports leave them out. */
  includeReference?: boolean;
}

export function hasReferenceLayers(sprite: Sprite): boolean {
  return sprite.layers.some((layer) => layer.reference);
}

/** The sprite as exports see it: reference layers hidden. */
export function withoutReferenceLayers(sprite: Sprite): Sprite {
  if (!hasReferenceLayers(sprite)) {
    return sprite;
  }
  return {
    ...sprite,
    layers: sprite.layers.map((layer) =>
      layer.reference ? { ...layer, visible: false } : layer,
    ),
  };
}

/**
 * Composites the visible layers of one frame, bottom first, into straight-alpha RGBA
 * (4 bytes per pixel). The editor canvas and agent screenshots both render from this.
 *
 * Pass `into` (for example an `ImageData`'s `data`) to have the pixels written there instead of
 * into a new array; it is returned.
 *
 * Runs in the Rust core (packages/core/rust) where WebAssembly is available, and gives the same
 * bytes as {@link flattenFrameReference}, which runs everywhere else.
 */
export function flattenFrame(
  sprite: Sprite,
  frameId: string,
  into?: Uint8ClampedArray,
  options: FlattenOptions = {},
): Uint8ClampedArray {
  if (!options.includeReference && hasReferenceLayers(sprite)) {
    return flattenFrame(withoutReferenceLayers(sprite), frameId, into, {
      includeReference: true,
    });
  }
  if (!sprite.frames.some((frame) => frame.id === frameId)) {
    throw new MotifError("frame_not_found", `No frame "${frameId}".`);
  }
  const length = sprite.width * sprite.height * 4;
  if (into && into.length !== length) {
    // Keep what `into.set(flattenFrame(...))` would do with a mismatched target.
    into.set(flattenFrame(sprite, frameId));
    return into;
  }
  const core = coreWasm();
  const output = core ? flattenInWasm(core, sprite, frameId, into) : null;
  if (output) {
    return output;
  }
  const reference = flattenFrameReference(sprite, frameId);
  if (into) {
    into.set(reference);
    return into;
  }
  return reference;
}

/**
 * Whether the sprite needs the full compositor: groups, or a blend mode other than normal.
 * Without them every layer is laid straight over the ones below, which the Rust core does.
 */
export function usesLayerCompositing(sprite: Sprite): boolean {
  return (
    sprite.colorMode !== "indexed" ||
    sprite.layers.some(
      (layer) =>
        layer.group ||
        (layer.blendMode !== undefined && layer.blendMode !== "normal"),
    )
  );
}

/** The visible layers of a frame that have a cel, bottom first: what compositing reads. */
export function compositedLayers(
  sprite: Sprite,
  frameId: string,
): { opacity: number; pixels: Uint8Array }[] {
  const layers: { opacity: number; pixels: Uint8Array }[] = [];
  for (const layer of sprite.layers) {
    const cel = sprite.cels.get(celKey({ layer: layer.id, frame: frameId }));
    if (!layer.visible || layer.opacity <= 0 || !cel) {
      continue;
    }
    // Only indexed sprites reach the Rust core (see usesLayerCompositing).
    layers.push({ opacity: layer.opacity, pixels: cel.pixels as Uint8Array });
  }
  return layers;
}

/**
 * Copies one frame's layers into the module, composites them there, and leaves the RGBA at
 * `outputAt`. Returns false where the reference would throw (it then runs and throws).
 */
export function flattenIntoWasm(
  core: CoreWasm,
  palette: Uint32Array,
  layers: readonly { opacity: number; pixels: Uint8Array }[],
  pixelCount: number,
  regions: { palette: number; opacities: number; pixels: number },
  outputAt: number,
): boolean {
  const buffer = core.memory.buffer;
  const bytes = new Uint8Array(buffer);
  new Uint32Array(buffer, regions.palette, palette.length).set(palette);
  const opacities = new Float64Array(buffer, regions.opacities, layers.length);
  for (let index = 0; index < layers.length; index++) {
    const { opacity, pixels } = layers[index];
    if (pixels.length < pixelCount) {
      return false;
    }
    opacities[index] = opacity;
    bytes.set(
      pixels.length === pixelCount ? pixels : pixels.subarray(0, pixelCount),
      regions.pixels + index * pixelCount,
    );
  }
  return (
    core.flatten_layers(
      regions.palette,
      palette.length,
      regions.opacities,
      regions.pixels,
      layers.length,
      pixelCount,
      outputAt,
    ) === 1
  );
}

function flattenInWasm(
  core: CoreWasm,
  sprite: Sprite,
  frameId: string,
  into: Uint8ClampedArray | undefined,
): Uint8ClampedArray | null {
  if (usesLayerCompositing(sprite)) {
    return null;
  }
  const palette = packPalette(sprite.palette.colors);
  const pixelCount = sprite.width * sprite.height;
  const layers = compositedLayers(sprite, frameId);
  if (layers.length === 0) {
    return into ? into.fill(0) : new Uint8ClampedArray(pixelCount * 4);
  }
  const sizes = [
    palette.length * 4,
    layers.length * 8,
    layers.length * pixelCount,
    pixelCount * 4,
  ];
  const [paletteAt, opacitiesAt, pixelsAt, outputAt] = reserveRegions(
    core,
    sizes,
  );
  const ok = flattenIntoWasm(
    core,
    palette,
    layers,
    pixelCount,
    { palette: paletteAt, opacities: opacitiesAt, pixels: pixelsAt },
    outputAt,
  );
  // Read the buffer again: the call may have grown the module's memory.
  let output: Uint8ClampedArray | null = null;
  if (ok) {
    const result = new Uint8ClampedArray(
      core.memory.buffer,
      outputAt,
      pixelCount * 4,
    );
    if (into) {
      into.set(result);
      output = into;
    } else {
      output = result.slice();
    }
  }
  trimScratch(
    core,
    sizes.reduce((sum, size) => sum + size, 0),
  );
  return output;
}

/** The TypeScript compositor: the behaviour the Rust core reproduces, bit for bit. */
export function flattenFrameReference(
  sprite: Sprite,
  frameId: string,
): Uint8ClampedArray {
  if (!sprite.frames.some((frame) => frame.id === frameId)) {
    throw new MotifError("frame_not_found", `No frame "${frameId}".`);
  }
  const lookup = sprite.palette.colors.map(parseHexColor);
  const pixelCount = sprite.width * sprite.height;
  const output = new Uint8ClampedArray(pixelCount * 4);
  if (usesLayerCompositing(sprite)) {
    compositeGroup(sprite, frameId, lookup, undefined, output);
    return output;
  }
  for (const layer of sprite.layers) {
    const cel = sprite.cels.get(celKey({ layer: layer.id, frame: frameId }));
    if (!layer.visible || layer.opacity <= 0 || !cel) {
      continue;
    }
    for (let index = 0; index < pixelCount; index++) {
      const color = lookup[cel.pixels[index]];
      const sourceAlpha = (color.a / 255) * layer.opacity;
      if (sourceAlpha <= 0) {
        continue;
      }
      const offset = index * 4;
      const destinationAlpha = output[offset + 3] / 255;
      const alpha = sourceAlpha + destinationAlpha * (1 - sourceAlpha);
      const blend = (source: number, destination: number): number =>
        (source * sourceAlpha +
          destination * destinationAlpha * (1 - sourceAlpha)) /
        alpha;
      output[offset] = blend(color.r, output[offset]);
      output[offset + 1] = blend(color.g, output[offset + 1]);
      output[offset + 2] = blend(color.b, output[offset + 2]);
      output[offset + 3] = alpha * 255;
    }
  }
  return output;
}

/**
 * Composites the layers directly inside one group (or the top level), bottom first, into
 * `output`. A group at full opacity with normal blending passes through: its layers blend
 * straight onto what is below. Any other group is composited on its own first, then laid down
 * as one image, so where its layers overlap the lower one does not show through.
 */
function compositeGroup(
  sprite: Sprite,
  frameId: string,
  lookup: readonly { r: number; g: number; b: number; a: number }[],
  parent: string | undefined,
  output: Uint8ClampedArray,
): void {
  const children = sprite.layers.filter(
    (layer: Layer) => layer.parent === parent,
  );
  for (const layer of children) {
    const { opacity } = layer;
    if (!layer.visible || opacity <= 0) {
      continue;
    }
    const mode = layer.blendMode ?? "normal";
    if (layer.group) {
      if (!compositesSeparately(layer)) {
        compositeGroup(sprite, frameId, lookup, layer.id, output);
      } else {
        const image = new Uint8ClampedArray(output.length);
        compositeGroup(sprite, frameId, lookup, layer.id, image);
        blendImage(output, image, opacity, mode);
      }
      continue;
    }
    const cel = sprite.cels.get(celKey({ layer: layer.id, frame: frameId }));
    if (!cel) {
      continue;
    }
    const image = new Uint8ClampedArray(output.length);
    if (cel.pixels instanceof Uint32Array) {
      // RGBA words, red in the low byte.
      for (let index = 0; index < cel.pixels.length; index++) {
        const word = cel.pixels[index];
        const offset = index * 4;
        image[offset] = word & 0xff;
        image[offset + 1] = (word >>> 8) & 0xff;
        image[offset + 2] = (word >>> 16) & 0xff;
        image[offset + 3] = word >>> 24;
      }
    } else {
      for (let index = 0; index < cel.pixels.length; index++) {
        const color = lookup[cel.pixels[index]];
        const offset = index * 4;
        image[offset] = color.r;
        image[offset + 1] = color.g;
        image[offset + 2] = color.b;
        image[offset + 3] = color.a;
      }
    }
    blendImage(output, image, opacity, mode);
  }
}
