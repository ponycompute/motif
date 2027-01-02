import {
  adjustPaletteOps,
  adjustPixelOps,
  type CelTarget,
  type Clip,
  type ColorAdjustment,
  celKey,
  colorsInRegion,
  getCel,
  isDirectColor,
  linkedKeys,
  type OutlinePlacement,
  outlinePoints,
  type PixelWrite,
  type Sprite,
} from "@motif/core";
import type { ClientOp } from "../session/document-client";

/** What the outline dialog is set to. */
export interface OutlineDraft {
  kind: "outline";
  /** A drawing colour: a palette index, or an RGBA word. */
  color: number;
  placement: OutlinePlacement;
  corners: boolean;
}

/** What the adjust colours dialog is set to. */
export interface AdjustDraft extends Required<ColorAdjustment> {
  kind: "adjust";
  /** Palette colours, wherever they are used, or only the selection or layer's own pixels. */
  scope: "palette" | "pixels";
}

export type EffectDraft = OutlineDraft | AdjustDraft;

export interface EffectResult {
  /** The step's name in the activity list. */
  label: string;
  /** Empty when it would change nothing. */
  ops: ClientOp[];
  /** The sprite as it would look, for display only. */
  preview: Sprite;
  /** How many palette colours change, are added, and did not fit in the palette. */
  recolored: number;
  added: number;
  approximated: number;
}

const signed = (value: number): string =>
  `${value > 0 ? "+" : "−"}${Math.abs(value)}`;

/** "Hue +30°, lightness −10" */
function adjustLabel({ hue, saturation, lightness }: AdjustDraft): string {
  const parts = [
    hue !== 0 && `hue ${signed(hue)}°`,
    saturation !== 0 && `saturation ${signed(saturation)}`,
    lightness !== 0 && `lightness ${signed(lightness)}`,
  ].filter(Boolean);
  const text = parts.join(", ") || "adjust colours";
  return text[0].toUpperCase() + text.slice(1);
}

function previewOf(sprite: Sprite, ops: readonly ClientOp[]): Sprite {
  const colors = [...sprite.palette.colors];
  const cels = new Map(sprite.cels);
  for (const op of ops) {
    if (op.type === "set_palette_color") {
      colors[op.index] = op.color;
    } else if (op.type === "add_palette_colors") {
      colors.push(...op.colors);
    } else if (op.type === "set_pixels") {
      const key = celKey(op.target);
      const cel = sprite.cels.get(key);
      if (!cel) {
        continue;
      }
      const pixels = cel.pixels.slice();
      for (const { x, y, color } of op.pixels) {
        pixels[y * sprite.width + x] = color;
      }
      // Cels linked to this one show the same pixels.
      for (const shown of [key, ...linkedKeys(sprite.cels, key)]) {
        cels.set(shown, { ...cel, pixels });
      }
    }
  }
  return { ...sprite, palette: { ...sprite.palette, colors }, cels };
}

/**
 * What an outline or a colour change would do to the selected pixels of each target cel, or
 * to the whole of them. The same ops make the preview and, on Apply, the edit.
 */
export function runEffect(
  sprite: Sprite,
  targets: readonly CelTarget[],
  region: Clip | undefined,
  draft: EffectDraft,
): EffectResult {
  const drawn = targets.filter((target) => sprite.cels.has(celKey(target)));
  let ops: ClientOp[] = [];
  let added = 0;
  let approximated = 0;
  if (draft.kind === "outline") {
    ops = drawn.flatMap((target) => {
      const before = getCel(sprite, target).pixels;
      const pixels: PixelWrite[] = outlinePoints(
        before,
        sprite.width,
        sprite.height,
        { ...draft, region },
      )
        .filter(({ x, y }) => before[y * sprite.width + x] !== draft.color)
        .map((point) => ({ ...point, color: draft.color }));
      return pixels.length > 0
        ? [{ type: "set_pixels" as const, target, pixels }]
        : [];
    });
  } else if (draft.scope === "palette" && !isDirectColor(sprite.colorMode)) {
    ops = adjustPaletteOps(
      sprite,
      draft,
      region && drawn.length > 0
        ? new Set(
            drawn.flatMap((target) => [
              ...colorsInRegion(sprite, target, region),
            ]),
          )
        : undefined,
    );
  } else {
    const result = adjustPixelOps(sprite, drawn, draft, { region });
    ops = result.ops;
    added = result.added.length;
    approximated = result.approximated;
  }
  return {
    label: draft.kind === "outline" ? "Outline" : adjustLabel(draft),
    ops,
    preview: previewOf(sprite, ops),
    recolored: ops.filter((op) => op.type === "set_palette_color").length,
    added,
    approximated,
  };
}
