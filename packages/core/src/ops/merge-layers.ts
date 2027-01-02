import { flattenFrame } from "../compose/flatten";
import { MotifError } from "../errors";
import {
  isDirectColor,
  nearestPaletteIndex,
  type PixelData,
  packHex,
  packRgba,
  rgbaToHex,
  toGray,
} from "../sprite/color-mode";
import { layerBlock } from "../sprite/layer-tree";
import {
  blankCelPixels,
  type Cel,
  celKey,
  type Layer,
  MAX_PALETTE_SIZE,
  type Sprite,
} from "../sprite/sprite";
import type { Op, StructureOp } from "./op";

export type MergeOp = Extract<
  StructureOp,
  { type: "merge_down" | "merge_group" }
>;

/** Why the layer cannot be merged into the one below it, as a sentence, or null when it can. */
export function mergeDownProblem(
  layers: readonly Layer[],
  layerId: string,
): string | null {
  const index = layers.findIndex((layer) => layer.id === layerId);
  const upper = layers[index];
  const lower = layers[index - 1];
  if (!upper || upper.group) {
    return "Only a layer can be merged down, not a group. Merge the group into one layer first.";
  }
  if (!lower || lower.parent !== upper.parent) {
    return "There is no layer right below it in the same group.";
  }
  if (lower.group) {
    return `"${lower.name}", right below it, is a group. Merge that into one layer first.`;
  }
  if (lower.visible !== upper.visible) {
    return `"${(lower.visible ? upper : lower).name}" is hidden. Show both layers, or hide both, first.`;
  }
  if ((lower.reference ?? false) !== (upper.reference ?? false)) {
    return `"${(lower.reference ? lower : upper).name}" is a reference layer, which exports leave out. Make both the same kind first.`;
  }
  return null;
}

interface MergePlan {
  /** The layer the merge leaves, in the place of the stack positions `start` to `end`. */
  result: Layer;
  start: number;
  end: number;
  /** What is drawn into it: a stack of its own, bottom first. */
  stack: Layer[];
}

function planMerge(sprite: Sprite, op: MergeOp): MergePlan {
  const { layers } = sprite;
  const index = layers.findIndex((layer) => layer.id === op.layer);
  if (index < 0) {
    throw new MotifError(
      "layer_not_found",
      `${op.type}: no layer "${op.layer}". Layers: ${layers.map((layer) => layer.id).join(", ")}.`,
    );
  }
  if (op.type === "merge_down") {
    const problem = mergeDownProblem(layers, op.layer);
    if (problem) {
      throw new MotifError("invalid_argument", `merge_down: ${problem}`);
    }
    // Both opacities are drawn into the pixels. The lower layer's blend mode stays on it.
    const result: Layer = { ...layers[index - 1], opacity: 1 };
    delete result.tileset;
    return {
      result,
      start: index - 1,
      end: index,
      stack: [layers[index - 1], layers[index]].map((layer) => {
        const { parent: _, ...rest } = layer;
        return { ...rest, visible: true };
      }),
    };
  }
  const group = layers[index];
  if (!group.group) {
    throw new MotifError(
      "invalid_argument",
      `merge_group: layer "${op.layer}" is not a group. Use merge_down to merge it into the layer below.`,
    );
  }
  const [start, end] = layerBlock(layers, index);
  // The group becomes the layer, so its opacity and blend mode still apply to the result.
  const result: Layer = { ...group };
  delete result.group;
  delete result.isolated;
  // A group's flags (folded shut, say) mean nothing on a layer.
  delete result.asepriteFlags;
  return {
    result,
    start,
    end,
    stack: layers.slice(start, end).map((layer) => {
      const { parent, ...rest } = layer;
      return {
        ...rest,
        ...(parent === group.id ? {} : { parent }),
        visible: layer.visible && !layer.reference,
      };
    }),
  };
}

/** One frame of the stack as RGBA words (grey in a grayscale sprite), 0 where transparent. */
function renderStack(
  sprite: Sprite,
  stack: Layer[],
  frameId: string,
): Uint32Array {
  const rgba = flattenFrame({ ...sprite, layers: stack }, frameId, undefined, {
    includeReference: true,
  });
  const words = new Uint32Array(rgba.length / 4);
  for (let index = 0; index < words.length; index++) {
    const at = index * 4;
    const word = packRgba(rgba[at], rgba[at + 1], rgba[at + 2], rgba[at + 3]);
    words[index] = sprite.colorMode === "grayscale" ? toGray(word) : word;
  }
  return words;
}

/**
 * Rendered pixels as palette indices. A pixel that shows one of the stack's own pixels as it
 * is keeps that index, even when the palette has the colour twice; a mixed colour becomes the
 * nearest one in the palette.
 */
function wordsToIndices(
  sprite: Sprite,
  stack: readonly Layer[],
  frameId: string,
  words: Uint32Array,
): Uint8Array {
  const palette = sprite.palette.colors;
  const packed = palette.map(packHex);
  const sources = stack
    .filter((layer) => layer.visible)
    .map((layer) =>
      sprite.cels.get(celKey({ layer: layer.id, frame: frameId })),
    )
    .filter((cel): cel is Cel => cel !== undefined)
    .reverse();
  const nearest = new Map<number, number>();
  return Uint8Array.from(words, (word, index) => {
    if (word === 0) {
      return 0;
    }
    for (const { pixels } of sources) {
      if (packed[pixels[index]] === word) {
        return pixels[index];
      }
    }
    let color = nearest.get(word);
    if (color === undefined) {
      color = nearestPaletteIndex(palette, word);
      nearest.set(word, color);
    }
    return color;
  });
}

/** The frames that differ in what the stack draws: frames whose cels are all linked share one. */
function framesByContent(sprite: Sprite, stack: readonly Layer[]): string[][] {
  const ids = new Map<Cel, number>();
  const groups = new Map<string, string[]>();
  for (const frame of sprite.frames) {
    const key = stack
      .map((layer) => {
        const cel = sprite.cels.get(
          celKey({ layer: layer.id, frame: frame.id }),
        );
        if (!cel) {
          return "";
        }
        const id = ids.get(cel) ?? ids.size;
        ids.set(cel, id);
        return id;
      })
      .join(",");
    groups.set(key, [...(groups.get(key) ?? []), frame.id]);
  }
  return [...groups.values()];
}

function samePixels(a: PixelData, b: PixelData): boolean {
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

/** Applies a merge in place. Frames that were linked on every merged layer stay linked. */
export function mergeLayers(sprite: Sprite, op: MergeOp): void {
  const { result, start, end, stack } = planMerge(sprite, op);
  const merged = framesByContent(sprite, stack).map((frames) => {
    const words = stack.some((layer) => layer.visible)
      ? renderStack(sprite, stack, frames[0])
      : undefined;
    const pixels = !words
      ? blankCelPixels(sprite)
      : isDirectColor(sprite.colorMode)
        ? words
        : wordsToIndices(sprite, stack, frames[0], words);
    return { frames, pixels };
  });
  for (const { frames, pixels } of merged) {
    const existing = sprite.cels.get(
      celKey({ layer: result.id, frame: frames[0] }),
    );
    const cel =
      existing && samePixels(existing.pixels, pixels) ? existing : { pixels };
    for (const frame of frames) {
      sprite.cels.set(celKey({ layer: result.id, frame }), cel);
    }
  }
  for (const layer of sprite.layers.slice(start, end + 1)) {
    if (layer.id === result.id) {
      continue;
    }
    for (const frame of sprite.frames) {
      sprite.cels.delete(celKey({ layer: layer.id, frame: frame.id }));
    }
  }
  sprite.layers = [
    ...sprite.layers.slice(0, start),
    result,
    ...sprite.layers.slice(end + 1),
  ];
}

/**
 * The ops for a merge that keeps its colours. Opacity and blend modes can mix colours an
 * indexed sprite's palette lacks; they are added to it first, as far as it has room.
 * `colorsLost` counts the ones that did not fit and become the nearest palette colour.
 */
export function mergeLayerOps(
  sprite: Sprite,
  op: MergeOp,
): {
  ops: Extract<Op, MergeOp | { type: "add_palette_colors" }>[];
  colorsLost: number;
} {
  const { stack } = planMerge(sprite, op);
  if (isDirectColor(sprite.colorMode)) {
    return { ops: [op], colorsLost: 0 };
  }
  const known = new Set(sprite.palette.colors.map(packHex));
  const missing = new Set<number>();
  for (const [frame] of framesByContent(sprite, stack)) {
    for (const word of renderStack(sprite, stack, frame)) {
      if (word !== 0 && !known.has(word)) {
        missing.add(word);
      }
    }
  }
  const room = MAX_PALETTE_SIZE - sprite.palette.colors.length;
  const added = [...missing].slice(0, room).map(rgbaToHex);
  return {
    ops: [
      ...(added.length > 0
        ? [{ type: "add_palette_colors" as const, colors: added }]
        : []),
      op,
    ],
    colorsLost: missing.size - added.length,
  };
}
