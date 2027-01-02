import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import type { Slice, Transaction } from "@motif/core";
import {
  type CelTarget,
  type Clip,
  COMPACT_ALPHABET,
  MotifError,
  packHex,
  type Rect,
  type Sprite,
  spriteColor,
} from "@motif/core";
import {
  type RevertOutcome,
  type Session,
  summarizeTransaction,
} from "@motif/session";
import { z } from "zod";

export const layerSchema = z
  .string()
  .optional()
  .describe(
    'Layer id such as "L1". Required when the sprite has more than one layer.',
  );
export const frameSchema = z
  .string()
  .optional()
  .describe(
    'Frame id such as "F1". Required when the sprite has more than one frame.',
  );
export const colorSchema = z
  .union([z.number().int().min(0), z.string().min(1).max(9)])
  .describe(
    'Palette index (0 is transparent), its text-grid character such as "a" for index 10, or in an rgb or grayscale sprite any colour as "#rrggbb" or "#rrggbbaa".',
  );
export const taskSchema = z
  .string()
  .trim()
  .min(1)
  .max(80)
  .optional()
  .describe(
    'The user\'s request this edit is for, in a few words of their language, such as "blue cape". Always set it, with exactly the same text on every edit for that request: the user can then revert the whole request in one step. Use new text for their next request.',
  );
export const regionShape = {
  x: z
    .number()
    .int()
    .optional()
    .describe("Left edge of the region. Defaults to 0."),
  y: z
    .number()
    .int()
    .optional()
    .describe("Top edge of the region. Defaults to 0."),
  width: z
    .number()
    .int()
    .min(1)
    .optional()
    .describe("Defaults to the rest of the canvas."),
  height: z
    .number()
    .int()
    .min(1)
    .optional()
    .describe("Defaults to the rest of the canvas."),
};

export const clipToSelectionSchema = z
  .boolean()
  .optional()
  .describe(
    'Change nothing outside the user\'s current selection in the editor. Use it when they ask you to fix "this part".',
  );

/** The user's selection when the call asked to stay inside it. */
export function resolveClip(
  session: Session,
  clipToSelection: boolean | undefined,
): Clip | undefined {
  if (!clipToSelection) {
    return undefined;
  }
  const selection = session.getPresence()?.selection;
  if (!selection) {
    throw new MotifError(
      "invalid_argument",
      "clipToSelection was set, but the user has nothing selected in the editor. Ask them to select a region, or leave clipToSelection out.",
    );
  }
  return selection;
}

export function text(value: string): CallToolResult {
  return { content: [{ type: "text", text: value }] };
}

/** Runs a tool body, turning document errors into tool errors the agent can act on. */
export async function respond(
  body: () => CallToolResult | Promise<CallToolResult>,
): Promise<CallToolResult> {
  try {
    return await body();
  } catch (error) {
    if (error instanceof MotifError) {
      return {
        isError: true,
        content: [{ type: "text", text: `${error.code}: ${error.message}` }],
      };
    }
    throw error;
  }
}

/**
 * The cel a tool call addresses. With one layer and one frame there is nothing to choose;
 * otherwise the agent has to say which, so that it never draws on the wrong one by default.
 */
export function resolveTarget(
  sprite: Sprite,
  layer: string | undefined,
  frame: string | undefined,
): CelTarget {
  if (layer === undefined && sprite.layers.length > 1) {
    throw new MotifError(
      "invalid_argument",
      `This sprite has ${sprite.layers.length} layers, so say which one with "layer". Layers, bottom first: ${sprite.layers.map((candidate) => `${candidate.id} "${candidate.name}"`).join(", ")}.`,
    );
  }
  if (frame === undefined && sprite.frames.length > 1) {
    throw new MotifError(
      "invalid_argument",
      `This sprite has ${sprite.frames.length} frames, so say which one with "frame". Frames: ${sprite.frames.map((candidate) => candidate.id).join(", ")}.`,
    );
  }
  return {
    layer: layer ?? sprite.layers[0].id,
    frame: frame ?? sprite.frames[0].id,
  };
}

/** A colour argument as the sprite stores it: a palette index, or an RGBA word in rgb and grayscale sprites. */
export function resolveColor(sprite: Sprite, color: number | string): number {
  if (typeof color === "string" && color.startsWith("#")) {
    const word = packHex(color);
    if (sprite.colorMode !== "indexed") {
      return word;
    }
    const index = sprite.palette.colors.findIndex(
      (swatch, at) => at > 0 && packHex(swatch) === word,
    );
    if (index < 0) {
      throw new MotifError(
        "invalid_color",
        `${color} is not in this indexed sprite's palette. Add it with edit_palette, or use a palette index.`,
      );
    }
    return index;
  }
  return spriteColor(sprite, paletteIndex(color));
}

function paletteIndex(color: number | string): number {
  if (typeof color === "number") {
    return color;
  }
  const index = COMPACT_ALPHABET.indexOf(color);
  if (index < 0) {
    throw new MotifError(
      "invalid_color",
      `"${color}" is not a colour. Use a palette index, or a grid character: "." 1-9 a-z A-Z.`,
    );
  }
  return index;
}

export function resolveRegion(
  sprite: Sprite,
  region: { x?: number; y?: number; width?: number; height?: number },
): Rect | undefined {
  if (
    region.x === undefined &&
    region.y === undefined &&
    region.width === undefined &&
    region.height === undefined
  ) {
    return undefined;
  }
  const x = region.x ?? 0;
  const y = region.y ?? 0;
  return {
    x,
    y,
    width: region.width ?? Math.max(1, sprite.width - x),
    height: region.height ?? Math.max(1, sprite.height - y),
  };
}

export function describeRect(rect: Rect): string {
  return `x ${rect.x}..${rect.x + rect.width - 1}, y ${rect.y}..${rect.y + rect.height - 1}`;
}

/** A slice in one line, for replies and get_document. */
export function describeSlice(slice: Slice): string {
  const parts = [
    `"${slice.name}" ${slice.width}x${slice.height} at (${slice.x}, ${slice.y})`,
  ];
  if (slice.center) {
    const { x, y, width, height } = slice.center;
    parts.push(`nine-slice center ${width}x${height} at (${x}, ${y})`);
  }
  if (slice.pivot) {
    parts.push(`pivot (${slice.pivot.x}, ${slice.pivot.y})`);
  }
  return parts.join(", ");
}

export function describeCommit(transaction: Transaction | null): string {
  if (!transaction) {
    return "Nothing changed: the document was already in that state.";
  }
  const summary = summarizeTransaction(transaction, false);
  const parts: string[] = [];
  if (summary.changes.includes("pixels")) {
    const where = summary.bounds ? ` in ${describeRect(summary.bounds)}` : "";
    parts.push(`changed ${summary.changedPixels} px${where}`);
  }
  if (summary.changes.includes("palette")) {
    parts.push("changed the palette");
  }
  const resize = transaction.patches.find(
    (patch) =>
      patch.kind === "structure" &&
      (patch.before.width !== patch.after.width ||
        patch.before.height !== patch.after.height),
  );
  if (resize?.kind === "structure") {
    parts.push(
      `resized the canvas to ${resize.after.width}x${resize.after.height}`,
    );
  } else if (summary.changes.includes("structure")) {
    parts.push("changed layers, frames or tags");
  }
  return `${transaction.id}: ${parts.join("; ")}.`;
}

export function describeRevert(outcome: RevertOutcome): string {
  const skipped =
    outcome.skippedPixels > 0
      ? ` ${outcome.skippedPixels} px were left as they are because they were drawn over afterwards.`
      : "";
  const structural = outcome.transaction.patches.some(
    (patch) => patch.kind !== "pixels",
  )
    ? " Palette, layer or frame changes were undone too."
    : "";
  return `Reverted ${outcome.transaction.revertOf?.join(", ")}: restored ${outcome.restoredPixels} px.${skipped}${structural}`;
}
