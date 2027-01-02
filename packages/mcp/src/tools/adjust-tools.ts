import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import {
  adjustPaletteOps,
  adjustPixelOps,
  type Clip,
  intersectRects,
  isInClip,
  MotifError,
  type Op,
  type Rect,
} from "@motif/core";
import { z } from "zod";
import type { MotifMcpOptions } from "../server";
import { screenshotContent } from "./screenshot";
import {
  clipToSelectionSchema,
  colorSchema,
  describeCommit,
  frameSchema,
  layerSchema,
  regionShape,
  resolveClip,
  resolveColor,
  resolveRegion,
  resolveTarget,
  respond,
  taskSchema,
} from "./shared";

/** The part of the region that is in the selection too, when a call gives both. */
function narrow(
  rect: Rect | undefined,
  clip: Clip | undefined,
): Clip | undefined {
  if (!rect || !clip) {
    return rect ?? clip;
  }
  const box = intersectRects(rect, clip);
  if (!box) {
    throw new MotifError(
      "invalid_argument",
      "The region and the user's selection do not overlap.",
    );
  }
  return {
    ...box,
    mask: Uint8Array.from({ length: box.width * box.height }, (_, index) =>
      isInClip(
        clip,
        box.x + (index % box.width),
        box.y + Math.floor(index / box.width),
      )
        ? 1
        : 0,
    ),
  };
}

export function registerAdjustTools(
  server: McpServer,
  options: MotifMcpOptions,
): void {
  const { session, actor } = options;

  server.registerTool(
    "adjust_colors",
    {
      title: "Shift hue, saturation and lightness",
      description:
        'Changes the hue, saturation or lightness of colours that are already there, as one undoable step, keeping their shading. scope "palette" changes palette colours, and so everything drawn in them on every layer and frame: best for a recolour of a whole animation. scope "pixels" changes only one layer\'s pixels in one frame (or a region of it); an indexed sprite gains the new colours in its palette. An rgb or grayscale sprite only has "pixels".',
      inputSchema: {
        label: z
          .string()
          .min(1)
          .max(80)
          .describe('What this step is, such as "turn the cape blue".'),
        scope: z.enum(["palette", "pixels"]),
        hue: z
          .number()
          .min(-360)
          .max(360)
          .optional()
          .describe(
            "Degrees around the colour wheel: 120 turns red to green, green to blue and blue to red.",
          ),
        saturation: z
          .number()
          .min(-100)
          .max(100)
          .optional()
          .describe("-100 is grey, 100 twice as vivid. Greys stay grey."),
        lightness: z
          .number()
          .min(-100)
          .max(100)
          .optional()
          .describe("-100 is black, 100 white."),
        colors: z
          .array(colorSchema)
          .min(1)
          .optional()
          .describe(
            "Change only these colours, such as the three of one ramp. Defaults to all.",
          ),
        task: taskSchema,
        layer: layerSchema,
        frame: frameSchema,
        ...regionShape,
        clipToSelection: clipToSelectionSchema,
        preview: z
          .boolean()
          .optional()
          .describe("Also return a screenshot after the change."),
      },
    },
    ({ label, task, scope, layer, frame, preview, ...args }) =>
      respond(() => {
        const sprite = session.getSprite();
        const { hue, saturation, lightness } = args;
        const adjustment = { hue, saturation, lightness };
        const only = args.colors
          ? new Set(args.colors.map((color) => resolveColor(sprite, color)))
          : undefined;
        const rect = resolveRegion(sprite, args);
        let ops: Op[];
        const notes: string[] = [];
        if (scope === "palette") {
          if (layer !== undefined || rect || args.clipToSelection) {
            throw new MotifError(
              "invalid_argument",
              'scope "palette" changes every layer and frame, so it takes no layer, region or clipToSelection. Use "colors" to choose which colours change, or scope "pixels".',
            );
          }
          ops = adjustPaletteOps(sprite, adjustment, only);
          if (ops.length > 0) {
            notes.push(
              `Palette now: ${ops.map((op) => (op.type === "set_palette_color" ? `${op.index} ${op.color}` : "")).join(", ")}.`,
            );
          }
        } else {
          const first = sprite.palette.colors.length;
          const result = adjustPixelOps(
            sprite,
            [resolveTarget(sprite, layer, frame)],
            adjustment,
            {
              region: narrow(rect, resolveClip(session, args.clipToSelection)),
              only,
            },
          );
          ops = result.ops;
          if (result.added.length > 0) {
            notes.push(
              `Added to the palette: ${result.added.map((hex, index) => `${first + index} ${hex}`).join(", ")}.`,
            );
          }
          if (result.approximated > 0) {
            notes.push(
              `The palette is full, so ${result.approximated} colours became the nearest one in it.`,
            );
          }
        }
        const summary = [
          describeCommit(session.submit(actor(), { task, label, ops })),
          ...notes,
        ].join(" ");
        if (!preview) {
          return { content: [{ type: "text", text: summary }] };
        }
        const { image, caption } = screenshotContent(session.getSprite(), {
          frame: frame ?? sprite.frames[0].id,
        });
        return {
          content: [
            { type: "text", text: summary },
            image,
            { type: "text", text: caption },
          ],
        };
      }),
  );
}
