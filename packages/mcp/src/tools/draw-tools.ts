import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import {
  type CelTarget,
  decodeRows,
  gridForSprite,
  type Op,
  type Sprite,
  textGridModeFor,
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
  resolveClip,
  resolveColor,
  resolveTarget,
  respond,
  taskSchema,
  text,
} from "./shared";

const coordinate = z.number().int();
const labelSchema = z
  .string()
  .min(1)
  .max(80)
  .describe(
    'What this step is, for the user\'s activity list, such as "slime outline".',
  );
const previewSchema = z
  .boolean()
  .optional()
  .describe(
    "Also return a screenshot of the frame after the change. Defaults to false.",
  );

const shapeSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("pixels"),
    color: colorSchema,
    points: z
      .array(z.array(coordinate).length(2))
      .min(1)
      .describe("[x, y] pairs."),
  }),
  z.object({
    type: z.literal("line"),
    color: colorSchema,
    from: z.array(coordinate).length(2).describe("[x, y]"),
    to: z.array(coordinate).length(2).describe("[x, y], included in the line"),
  }),
  z.object({
    type: z.literal("rect"),
    color: colorSchema,
    x: coordinate,
    y: coordinate,
    width: coordinate.min(1),
    height: coordinate.min(1),
    filled: z
      .boolean()
      .optional()
      .describe("Defaults to true. False draws a 1px outline."),
  }),
  z.object({
    type: z.literal("ellipse"),
    color: colorSchema,
    x: coordinate.describe("Left edge of the bounding box."),
    y: coordinate.describe("Top edge of the bounding box."),
    width: coordinate.min(1),
    height: coordinate.min(1),
    filled: z
      .boolean()
      .optional()
      .describe("Defaults to true. False draws a 1px outline."),
  }),
  z.object({
    type: z.literal("fill"),
    color: colorSchema,
    x: coordinate,
    y: coordinate,
  }),
]);

function toOp(
  sprite: Sprite,
  shape: z.infer<typeof shapeSchema>,
  target: CelTarget,
): Op {
  const color = resolveColor(sprite, shape.color);
  switch (shape.type) {
    case "pixels":
      return {
        type: "set_pixels",
        target,
        pixels: shape.points.map(([x, y]) => ({ x, y, color })),
      };
    case "line":
      return {
        type: "line",
        target,
        from: { x: shape.from[0], y: shape.from[1] },
        to: { x: shape.to[0], y: shape.to[1] },
        color,
      };
    case "rect":
    case "ellipse":
      return {
        type: shape.type,
        target,
        rect: {
          x: shape.x,
          y: shape.y,
          width: shape.width,
          height: shape.height,
        },
        color,
        filled: shape.filled ?? true,
      };
    case "fill":
      return { type: "fill", target, at: { x: shape.x, y: shape.y }, color };
  }
}

export function registerDrawTools(
  server: McpServer,
  options: MotifMcpOptions,
): void {
  const { session, actor } = options;

  const commit = (
    label: string,
    task: string | undefined,
    ops: Op[],
    frame: string,
    preview: boolean | undefined,
    clipToSelection: boolean | undefined,
  ) => {
    const transaction = session.submit(actor(), {
      task,
      label,
      ops,
      clip: resolveClip(session, clipToSelection),
    });
    const summary = describeCommit(transaction);
    if (!preview) {
      return text(summary);
    }
    const { image, caption } = screenshotContent(session.getSprite(), {
      frame,
    });
    return {
      content: [
        { type: "text" as const, text: summary },
        image,
        { type: "text" as const, text: caption },
      ],
    };
  };

  server.registerTool(
    "draw",
    {
      title: "Draw shapes",
      description:
        "Draws shapes on one layer, in order, as a single undoable step: pixels, line, rect, ellipse (inscribed in its bounding box), fill (4-connected flood fill). Colour 0 erases. Anything outside the canvas is clipped. If any shape is invalid, none are drawn.",
      inputSchema: {
        label: labelSchema,
        shapes: z.array(shapeSchema).min(1),
        task: taskSchema,
        layer: layerSchema,
        frame: frameSchema,
        clipToSelection: clipToSelectionSchema,
        preview: previewSchema,
      },
    },
    ({ label, task, shapes, layer, frame, preview, clipToSelection }) =>
      respond(() => {
        const sprite = session.getSprite();
        const target = resolveTarget(sprite, layer, frame);
        return commit(
          label,
          task,
          shapes.map((shape) => toOp(sprite, shape, target)),
          target.frame,
          preview,
          clipToSelection,
        );
      }),
  );

  server.registerTool(
    "paint_grid",
    {
      title: "Paint a text grid",
      description:
        'Stamps a block of pixels written as text, one string per row and one character per pixel, with its top-left corner at (x, y). Every cell is written, and "." writes transparent, so this replaces the whole block. All rows must be the same width. Use the same characters read_pixels returns.',
      inputSchema: {
        label: labelSchema,
        x: coordinate.describe("Left edge of the block."),
        y: coordinate.describe("Top edge of the block."),
        rows: z
          .array(z.string())
          .min(1)
          .describe(
            'Rows from top to bottom, such as ["..11..", ".1221.", ".1221.", "..11.."].',
          ),
        task: taskSchema,
        layer: layerSchema,
        frame: frameSchema,
        clipToSelection: clipToSelectionSchema,
        preview: previewSchema,
      },
    },
    ({ label, task, x, y, rows, layer, frame, preview, clipToSelection }) =>
      respond(() => {
        const sprite = session.getSprite();
        const target = resolveTarget(sprite, layer, frame);
        const grid = decodeRows(
          rows,
          textGridModeFor(sprite.palette.colors.length),
        );
        return commit(
          label,
          task,
          [
            {
              type: "paint_grid",
              target,
              at: { x, y },
              grid: gridForSprite(sprite, grid),
            },
          ],
          target.frame,
          preview,
          clipToSelection,
        );
      }),
  );
}
