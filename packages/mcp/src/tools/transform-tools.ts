import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import {
  type CelTarget,
  MAX_TRANSFORM_SCALE,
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
  text,
} from "./shared";

const stepSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("move"),
    dx: z.number().int().describe("Pixels to the right; negative moves left."),
    dy: z.number().int().describe("Pixels down; negative moves up."),
    ...regionShape,
  }),
  z.object({
    type: z.literal("flip"),
    axis: z
      .enum(["horizontal", "vertical"])
      .describe('"horizontal" mirrors left to right.'),
    ...regionShape,
  }),
  z.object({
    type: z.literal("rotate"),
    angle: z
      .number()
      .min(-360)
      .max(360)
      .describe("Degrees clockwise, such as 90 or -15."),
    scaleX: z
      .number()
      .positive()
      .max(MAX_TRANSFORM_SCALE)
      .optional()
      .describe("Width factor: 2 doubles, 0.5 halves. Defaults to 1."),
    scaleY: z
      .number()
      .positive()
      .max(MAX_TRANSFORM_SCALE)
      .optional()
      .describe("Height factor. Defaults to 1."),
    smooth: z
      .boolean()
      .optional()
      .describe(
        "Keep diagonal edges clean when turning by odd angles (default true); false samples plain nearest pixels.",
      ),
    ...regionShape,
  }),
  z.object({
    type: z.literal("replace_color"),
    from: colorSchema,
    to: colorSchema,
    ...regionShape,
  }),
  z.object({
    type: z.literal("outline"),
    color: colorSchema,
    placement: z
      .enum(["outside", "inside"])
      .optional()
      .describe(
        '"outside" (default) colours the empty pixels around the shape, so it grows by 1px; "inside" recolours the shape\'s own edge, so its size stays.',
      ),
    corners: z
      .boolean()
      .optional()
      .describe(
        "Also outline where pixels only touch diagonally: square corners and doubled steps. Defaults to false, a clean 1px line.",
      ),
    ...regionShape,
  }),
]);

export function registerTransformTools(
  server: McpServer,
  options: MotifMcpOptions,
): void {
  const { session, actor } = options;

  server.registerTool(
    "transform",
    {
      title: "Move, flip, rotate, scale, recolour or outline",
      description:
        "Changes pixels that are already there, in order, as one undoable step. move shifts a region by (dx, dy): the region is left transparent and its pixels land on top of what was at the destination. flip mirrors a region in place. rotate turns a region by any angle and scales it about its centre, without new colours; the region is cleared and the result lands on top. replace_color swaps one palette index for another. outline draws a 1px line around what is drawn on this layer in the region; leave 1px free at the canvas edge for an outside one. Each step's region (x, y, width, height) defaults to the whole canvas. Use this instead of repainting when part of a drawing is in the wrong place.",
      inputSchema: {
        label: z
          .string()
          .min(1)
          .max(80)
          .describe('What this step is, such as "nudge helmet right".'),
        steps: z.array(stepSchema).min(1),
        task: taskSchema,
        layer: layerSchema,
        frame: frameSchema,
        clipToSelection: clipToSelectionSchema,
        preview: z
          .boolean()
          .optional()
          .describe("Also return a screenshot of the frame after the change."),
      },
    },
    ({ label, task, steps, layer, frame, preview, clipToSelection }) =>
      respond(() => {
        const sprite = session.getSprite();
        const target: CelTarget = resolveTarget(sprite, layer, frame);
        const ops = steps.map((step): Op => {
          const rect: Rect | undefined = resolveRegion(sprite, step);
          if (step.type === "move") {
            return { type: "shift", target, rect, dx: step.dx, dy: step.dy };
          }
          if (step.type === "flip") {
            return { type: "flip", target, rect, axis: step.axis };
          }
          if (step.type === "rotate") {
            return {
              type: "rotate",
              target,
              rect,
              angle: step.angle,
              scaleX: step.scaleX,
              scaleY: step.scaleY,
              smooth: step.smooth,
            };
          }
          if (step.type === "outline") {
            return {
              type: "outline",
              target,
              rect,
              color: resolveColor(sprite, step.color),
              placement: step.placement,
              corners: step.corners,
            };
          }
          return {
            type: "replace_color",
            target,
            rect,
            from: resolveColor(sprite, step.from),
            to: resolveColor(sprite, step.to),
          };
        });
        const summary = describeCommit(
          session.submit(actor(), {
            task,
            label,
            ops,
            clip: resolveClip(session, clipToSelection),
          }),
        );
        if (!preview) {
          return text(summary);
        }
        const { image, caption } = screenshotContent(session.getSprite(), {
          frame: target.frame,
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
