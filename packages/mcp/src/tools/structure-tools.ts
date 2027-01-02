import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import {
  applyOps,
  BLEND_MODES,
  type BlendMode,
  CANVAS_ANCHORS,
  COLOR_MODES,
  type ColorMode,
  colorModeOps,
  colorsLostToIndexed,
  deserializeSprite,
  type Layer,
  MAX_SPRITE_SIZE,
  type MergeOp,
  mergeLayerOps,
  type Op,
  type Sprite,
  serializeSprite,
} from "@motif/core";
import { z } from "zod";
import type { MotifMcpOptions } from "../server";
import {
  describeCommit,
  describeSlice,
  respond,
  taskSchema,
  text,
} from "./shared";

const layerId = z.string().describe('Layer id such as "L1".');
const frameId = z.string().describe('Frame id such as "F1".');
const name = z.string().min(1).max(80);

const paletteAction = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("set"),
    index: z
      .number()
      .int()
      .min(1)
      .describe(
        "Palette index to recolour. Every pixel using it changes colour.",
      ),
    color: z.string().describe('"#rrggbb"'),
  }),
  z.object({
    type: z.literal("add"),
    colors: z
      .array(z.string())
      .min(1)
      .describe('"#rrggbb" colours to append; they get the next free indices.'),
  }),
  z.object({
    type: z.literal("replace"),
    colors: z
      .array(z.string())
      .min(1)
      .max(255)
      .describe(
        "The whole palette after transparent index 0, in order: colours[0] becomes index 1. Pixels keep their indices, so they take the new colour in that slot. Refused if pixels use an index past the end.",
      ),
  }),
]);

const layerAction = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("add"),
    name: name.optional(),
    index: z
      .number()
      .int()
      .min(0)
      .optional()
      .describe(
        "Position in the stack, 0 = bottom. Defaults to the top, or with parent to the top of that group.",
      ),
    group: z
      .boolean()
      .optional()
      .describe(
        "Make a group: it holds layers instead of pixels, and its visibility, opacity and blend mode apply to them together.",
      ),
    parent: layerId.optional().describe("Put the new layer in this group."),
    reference: z
      .boolean()
      .optional()
      .describe(
        "A reference layer: a picture to trace or compare against. It shows in the editor but is left out of exports, screenshots and analysis.",
      ),
    tileset: z
      .string()
      .optional()
      .describe(
        'Make a tilemap layer of this tileset ("T1"): a grid of its tiles, empty to start. Place tiles with edit_tilesets; drawing on it edits the tiles under the brush, everywhere they are used.',
      ),
  }),
  z.object({
    type: z.literal("remove"),
    layer: layerId.describe("A group is removed with everything in it."),
  }),
  z.object({
    type: z.literal("duplicate"),
    layer: layerId.describe(
      "Copied on every frame to right above the original; a group is copied with everything in it.",
    ),
    name: name
      .optional()
      .describe('Name of the copy. Defaults to the name with " copy" added.'),
  }),
  z.object({
    type: z.literal("merge_down"),
    layer: layerId.describe(
      "Drawn into the layer right below it in the same group, on every frame, and then gone. The lower layer keeps its id, name and blend mode, and its opacity becomes 1. Both must be visible, or both hidden.",
    ),
  }),
  z.object({
    type: z.literal("merge_group"),
    layer: layerId.describe(
      "A group to turn into one layer with the same id, name, opacity and blend mode. Hidden and reference layers in it are dropped.",
    ),
  }),
  z.object({
    type: z.literal("update"),
    layer: layerId,
    name: name.optional(),
    visible: z.boolean().optional(),
    opacity: z.number().min(0).max(1).optional(),
    blendMode: z
      .enum(BLEND_MODES as [BlendMode, ...BlendMode[]])
      .optional()
      .describe(
        "How the layer's colours mix with the layers under it, as in image editors (multiply darkens, screen lightens, ...).",
      ),
    reference: z
      .boolean()
      .optional()
      .describe(
        "A reference layer: a picture to trace or compare against. It shows in the editor but is left out of exports, screenshots and analysis.",
      ),
  }),
  z.object({
    type: z.literal("move"),
    layer: layerId,
    index: z
      .number()
      .int()
      .min(0)
      .describe(
        "New position in the stack once the layer (with a group's contents) is taken out, 0 = bottom.",
      ),
    parent: layerId
      .nullable()
      .optional()
      .describe(
        "Put it in this group, or null for the top level. Left out, it stays in its group. A group's layers must sit together right under it.",
      ),
  }),
]);

const frameAction = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("add"),
    copyOf: frameId
      .optional()
      .describe(
        "Start as a copy of this frame instead of blank. The usual way to animate: copy, then change what moves.",
      ),
    linked: z
      .boolean()
      .optional()
      .describe(
        "With copyOf: link the new frame's cels to that frame's instead of copying them, so they always show the same pixels (a held pose). Drawing on either changes both.",
      ),
    index: z
      .number()
      .int()
      .min(0)
      .optional()
      .describe("Position in the timeline, 0 = first. Defaults to the end."),
    durationMs: z.number().int().min(1).optional(),
  }),
  z.object({ type: z.literal("remove"), frame: frameId }),
  z.object({
    type: z.literal("link"),
    layer: layerId,
    frames: z
      .array(frameId)
      .min(2)
      .describe(
        "Frames whose cels on this layer become one linked cel showing the first frame's pixels. Drawing on any of them changes all.",
      ),
  }),
  z.object({
    type: z.literal("unlink"),
    layer: layerId,
    frame: frameId,
  }),
  z.object({
    type: z.literal("set_duration"),
    frame: frameId,
    durationMs: z.number().int().min(1),
  }),
  z.object({
    type: z.literal("move"),
    frame: frameId,
    index: z
      .number()
      .int()
      .min(0)
      .describe(
        "New position in the timeline, 0 = first. Tags stay over the same positions.",
      ),
  }),
  z.object({
    type: z.literal("set_tag"),
    name,
    fromFrame: frameId,
    toFrame: frameId,
    direction: z
      .enum(["forward", "reverse", "pingpong"])
      .optional()
      .describe(
        "How the tag plays: forward, reverse, or pingpong (forward then back). Left out, an existing tag keeps its direction; a new one plays forward.",
      ),
  }),
  z.object({ type: z.literal("remove_tag"), name }),
]);

function toLayerOp(action: z.infer<typeof layerAction>): Op {
  switch (action.type) {
    case "add":
      return {
        type: "add_layer",
        name: action.name,
        index: action.index,
        group: action.group,
        parent: action.parent,
        reference: action.reference,
        tileset: action.tileset,
      };
    case "remove":
      return { type: "remove_layer", layer: action.layer };
    case "duplicate":
      return {
        type: "duplicate_layer",
        layer: action.layer,
        name: action.name,
      };
    case "merge_down":
    case "merge_group":
      return { type: action.type, layer: action.layer };
    case "update":
      return {
        type: "update_layer",
        layer: action.layer,
        name: action.name,
        visible: action.visible,
        opacity: action.opacity,
        blendMode: action.blendMode,
        reference: action.reference,
      };
    case "move":
      return {
        type: "move_layer",
        layer: action.layer,
        index: action.index,
        parent: action.parent,
      };
  }
}

function toFrameOp(action: z.infer<typeof frameAction>): Op {
  switch (action.type) {
    case "add":
      return {
        type: "add_frame",
        copyOf: action.copyOf,
        linked: action.linked,
        index: action.index,
        durationMs: action.durationMs,
      };
    case "remove":
      return { type: "remove_frame", frame: action.frame };
    case "link":
      return { type: "link_cels", layer: action.layer, frames: action.frames };
    case "unlink":
      return { type: "unlink_cel", layer: action.layer, frame: action.frame };
    case "set_duration":
      return {
        type: "update_frame",
        frame: action.frame,
        durationMs: action.durationMs,
      };
    case "move":
      return { type: "move_frame", frame: action.frame, index: action.index };
    case "set_tag":
      return {
        type: "set_tag",
        name: action.name,
        fromFrame: action.fromFrame,
        toFrame: action.toFrame,
        direction: action.direction,
      };
    case "remove_tag":
      return { type: "remove_tag", name: action.name };
  }
}

/**
 * The actions as ops. A merge in an indexed sprite first adds the colours it mixes to the
 * palette, which depends on the actions before it, so those are tried on a copy.
 */
function toLayerOps(
  sprite: Sprite,
  actions: z.infer<typeof layerAction>[],
): { ops: Op[]; colorsLost: number } {
  const plain = actions.map(toLayerOp);
  const merges = (op: Op): op is MergeOp =>
    op.type === "merge_down" || op.type === "merge_group";
  if (!plain.some(merges)) {
    return { ops: plain, colorsLost: 0 };
  }
  const scratch = deserializeSprite(serializeSprite(sprite));
  const ops: Op[] = [];
  let colorsLost = 0;
  for (const op of plain) {
    const merge = merges(op) ? mergeLayerOps(scratch, op) : undefined;
    const next = merge?.ops ?? [op];
    colorsLost += merge?.colorsLost ?? 0;
    applyOps(scratch, next);
    ops.push(...next);
  }
  return { ops, colorsLost };
}

function listLayers(layers: Layer[]): string {
  return layers
    .map(
      (layer) =>
        `${layer.id} "${layer.name}"${layer.group ? " (group)" : ""}${layer.parent ? ` in ${layer.parent}` : ""}${layer.visible ? "" : " (hidden)"}${layer.opacity < 1 ? ` (${Math.round(layer.opacity * 100)}%)` : ""}${layer.blendMode && layer.blendMode !== "normal" ? ` (${layer.blendMode})` : ""}`,
    )
    .join(", ");
}

function describeMergedColors(
  before: number,
  after: number,
  lost: number,
): string {
  const added =
    after > before
      ? ` Merging added the colours it mixed to the palette, as indices ${before}..${after - 1}.`
      : "";
  return lost > 0
    ? `${added} ${lost} mixed colours did not fit in the palette and became the nearest palette colour.`
    : added;
}

export function registerStructureTools(
  server: McpServer,
  options: MotifMcpOptions,
): void {
  const { session, actor } = options;

  server.registerTool(
    "edit_palette",
    {
      title: "Edit palette",
      description:
        "Recolours a palette index, appends new colours, or replaces the whole palette, as one undoable step. Indices never move, so existing pixels keep pointing at the same slot. A replacement may be shorter only if no pixel uses the slots it drops.",
      inputSchema: {
        label: z.string().min(1).max(80).optional(),
        task: taskSchema,
        actions: z.array(paletteAction).min(1),
      },
    },
    ({ label, task, actions }) =>
      respond(() => {
        const ops = actions.map(
          (action): Op =>
            action.type === "set"
              ? {
                  type: "set_palette_color",
                  index: action.index,
                  color: action.color,
                }
              : action.type === "replace"
                ? { type: "set_palette", colors: action.colors }
                : { type: "add_palette_colors", colors: action.colors },
        );
        const transaction = session.submit(actor(), {
          task,
          label: label ?? "Edit palette",
          ops,
        });
        const colors = session.getSprite().palette.colors;
        return text(
          `${describeCommit(transaction)} The palette now has indices 1..${colors.length - 1}.`,
        );
      }),
  );

  server.registerTool(
    "edit_layers",
    {
      title: "Edit layers",
      description:
        "Adds, removes, duplicates, merges, renames, hides, fades or restacks layers, as one undoable step. In an indexed sprite, colours a merge mixes from opacity or blend modes are added to the palette. A new layer starts empty on every frame and gets the next id (reported back). Layers are listed bottom first; later ones draw on top.",
      inputSchema: {
        label: z.string().min(1).max(80).optional(),
        task: taskSchema,
        actions: z.array(layerAction).min(1),
      },
    },
    ({ label, task, actions }) =>
      respond(() => {
        const paletteSize = session.getSprite().palette.colors.length;
        const { ops, colorsLost } = toLayerOps(session.getSprite(), actions);
        const transaction = session.submit(actor(), {
          task,
          label: label ?? "Edit layers",
          ops,
        });
        return text(
          `${describeCommit(transaction)} Layers, bottom first: ${listLayers(session.getSprite().layers)}.${describeMergedColors(paletteSize, session.getSprite().palette.colors.length, colorsLost)}`,
        );
      }),
  );

  server.registerTool(
    "edit_slices",
    {
      title: "Edit slices",
      description:
        "Adds, changes or removes slices: named rectangles that game engines read from the sprite sheet JSON (meta.slices) and .aseprite files, such as a UI panel's nine-slice, a hit box, or a pivot where the sprite stands. One shape per slice for every frame. As one undoable step.",
      inputSchema: {
        label: z.string().min(1).max(80).optional(),
        task: taskSchema,
        actions: z
          .array(
            z.discriminatedUnion("type", [
              z.object({
                type: z.literal("set"),
                name: z
                  .string()
                  .min(1)
                  .max(80)
                  .describe(
                    "Creates the slice, or changes the one with this name.",
                  ),
                rename: z.string().min(1).max(80).optional(),
                x: z.number().int().optional(),
                y: z.number().int().optional(),
                width: z.number().int().min(1).optional(),
                height: z.number().int().min(1).optional(),
                center: z
                  .object({
                    x: z.number().int().min(0),
                    y: z.number().int().min(0),
                    width: z.number().int().min(1),
                    height: z.number().int().min(1),
                  })
                  .nullable()
                  .optional()
                  .describe(
                    "Nine-slice: the middle part that stretches, relative to the slice's top-left. null removes it.",
                  ),
                pivot: z
                  .object({ x: z.number().int(), y: z.number().int() })
                  .nullable()
                  .optional()
                  .describe(
                    "The point engines place and rotate the sprite by, relative to the slice's top-left. null removes it.",
                  ),
                color: z
                  .string()
                  .optional()
                  .describe('How the editor outlines it, "#rrggbb".'),
              }),
              z.object({ type: z.literal("remove"), name: z.string() }),
            ]),
          )
          .min(1),
      },
    },
    ({ label, task, actions }) =>
      respond(() => {
        const ops: Op[] = actions.map((action) =>
          action.type === "remove"
            ? { type: "remove_slice", name: action.name }
            : { ...action, type: "set_slice" },
        );
        const transaction = session.submit(actor(), {
          task,
          label: label ?? "Edit slices",
          ops,
        });
        const { slices } = session.getSprite();
        return text(
          `${describeCommit(transaction)} Slices: ${slices.map(describeSlice).join("; ") || "none"}.`,
        );
      }),
  );

  server.registerTool(
    "set_color_mode",
    {
      title: "Set colour mode",
      description:
        "Converts the whole sprite to indexed, rgb or grayscale colour, as one undoable step. Indexed pixels are palette indices; rgb pixels hold any colour; grayscale is rgb in greys. Going to indexed, the colours in use are added to the palette (up to 255) and any beyond that become the nearest palette colour.",
      inputSchema: {
        mode: z.enum(COLOR_MODES as [ColorMode, ...ColorMode[]]),
        task: taskSchema,
      },
    },
    ({ mode, task }) =>
      respond(() => {
        const sprite = session.getSprite();
        if (sprite.colorMode === mode) {
          return text(`The sprite is already in ${mode} colour.`);
        }
        const lost = colorsLostToIndexed(sprite);
        const transaction = session.submit(actor(), {
          task,
          label: `Convert to ${mode}`,
          ops: colorModeOps(sprite, mode),
        });
        return text(
          `${describeCommit(transaction)} The sprite is now ${mode}.${mode === "indexed" && lost > 0 ? ` ${lost} colours did not fit in the palette and became the nearest palette colour.` : ""}`,
        );
      }),
  );

  server.registerTool(
    "resize_canvas",
    {
      title: "Resize canvas",
      description:
        "Changes the canvas size of every layer and frame, keeping the drawing, as one undoable step. `anchor` says where the existing drawing sits in the new canvas; when shrinking, whatever falls outside is cut off. Use new_sprite instead to start over.",
      inputSchema: {
        width: z.number().int().min(1).max(MAX_SPRITE_SIZE),
        height: z.number().int().min(1).max(MAX_SPRITE_SIZE),
        anchor: z
          .enum(CANVAS_ANCHORS)
          .optional()
          .describe(
            'Defaults to "center". For a character that stands on the ground, "bottom" keeps its feet in place.',
          ),
        task: taskSchema,
      },
    },
    ({ width, height, anchor, task }) =>
      respond(() => {
        const before = session.getSprite();
        const from = `${before.width}x${before.height}`;
        const transaction = session.submit(actor(), {
          task,
          label: `Resize canvas to ${width}x${height}`,
          ops: [{ type: "resize_canvas", width, height, anchor }],
        });
        return text(
          transaction
            ? `${describeCommit(transaction)} It was ${from}; the drawing is anchored ${anchor ?? "center"}.`
            : `The canvas is already ${width}x${height}; nothing changed.`,
        );
      }),
  );

  server.registerTool(
    "edit_frames",
    {
      title: "Edit frames and tags",
      description:
        'Adds, removes, moves or retimes animation frames, links cels across frames, and names runs of frames with tags (such as "idle" or "walk") that play forward, reverse or pingpong, as one undoable step. A new frame gets the next id (reported back).',
      inputSchema: {
        label: z.string().min(1).max(80).optional(),
        task: taskSchema,
        actions: z.array(frameAction).min(1),
      },
    },
    ({ label, task, actions }) =>
      respond(() => {
        const ops = actions.map(toFrameOp);
        const transaction = session.submit(actor(), {
          task,
          label: label ?? "Edit frames",
          ops,
        });
        const sprite = session.getSprite();
        const frames = sprite.frames
          .map((frame) => `${frame.id} (${frame.durationMs} ms)`)
          .join(", ");
        const tags =
          sprite.tags
            .map((tag) => `"${tag.name}" ${tag.fromFrame}..${tag.toFrame}`)
            .join(", ") || "none";
        return text(
          `${describeCommit(transaction)} Frames in order: ${frames}. Tags: ${tags}.`,
        );
      }),
  );
}
