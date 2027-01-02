import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import {
  COLOR_MODES,
  COMPACT_ALPHABET,
  type ColorMode,
  createSprite,
  diffMask,
  formatSpriteGrid,
  isInClip,
  MAX_SPRITE_SIZE,
  readRegion,
  rgbaToHex,
  type Sprite,
  textGridModeFor,
} from "@motif/core";
import { z } from "zod";
import type { MotifMcpOptions } from "../server";
import { screenshotContent } from "./screenshot";
import {
  describeRect,
  describeSlice,
  frameSchema,
  layerSchema,
  regionShape,
  resolveRegion,
  resolveTarget,
  respond,
  text,
} from "./shared";
import { describeTileset } from "./tileset-tools";

const COLOR_MODE_NOTES = {
  indexed: "indexed colour: pixels hold palette indices.",
  rgb: 'RGB colour: pixels hold their own colours. Paint with a palette index (its swatch colour) or any "#rrggbb"/"#rrggbbaa"; the palette is a set of swatches.',
  grayscale:
    "grayscale: pixels hold their own grey levels; any colour painted becomes grey. The palette is a set of swatches.",
} as const;

/** One line per layer with linked cels, such as "Linked cels on L1: F1=F3=F4". */
function describeLinks(sprite: Sprite): string[] {
  const lines: string[] = [];
  for (const layer of sprite.layers) {
    const groups = new Map<unknown, string[]>();
    for (const frame of sprite.frames) {
      const cel = sprite.cels.get(`${layer.id}:${frame.id}`);
      if (cel) {
        groups.set(cel, [...(groups.get(cel) ?? []), frame.id]);
      }
    }
    const linked = [...groups.values()].filter((frames) => frames.length > 1);
    if (linked.length > 0) {
      lines.push(
        `Linked cels on ${layer.id} (drawing on one changes the others): ${linked.map((frames) => frames.join("=")).join(", ")}`,
      );
    }
  }
  return lines;
}

export function registerReadTools(
  server: McpServer,
  options: MotifMcpOptions,
): void {
  const { session, editorUrl } = options;

  server.registerTool(
    "get_document",
    {
      title: "Get document",
      description:
        "Size, palette, layers and frames of the open sprite, and where the user can watch it. Call this first.",
      inputSchema: {},
      annotations: { readOnlyHint: true },
    },
    () =>
      respond(() => {
        const sprite = session.getSprite();
        const mode = textGridModeFor(sprite.palette.colors.length);
        const palette = sprite.palette.colors.map((color, index) => {
          if (index === 0) {
            return "  0  .  transparent";
          }
          const character =
            mode === "compact"
              ? COMPACT_ALPHABET[index]
              : index.toString(16).padStart(2, "0");
          return `  ${index}  ${character}  ${color}`;
        });
        return text(
          [
            `Sprite "${sprite.name}": ${sprite.width}x${sprite.height} px, ${COLOR_MODE_NOTES[sprite.colorMode]}`,
            "Origin is the top-left pixel; x grows right, y grows down.",
            `Layers (bottom first): ${sprite.layers.map((layer) => `${layer.id} "${layer.name}"${layer.group ? ` (group, no pixels${layer.isolated ? ", blend modes stay inside it" : ""})` : ""}${layer.parent ? ` in ${layer.parent}` : ""}${layer.visible ? "" : " (hidden)"}${layer.blendMode && layer.blendMode !== "normal" ? ` (${layer.blendMode})` : ""}${layer.reference ? " (reference: not exported)" : ""}${layer.tileset ? ` (tilemap of ${layer.tileset})` : ""}`).join(", ")}`,
            `Frames: ${sprite.frames.map((frame) => `${frame.id} (${frame.durationMs} ms)`).join(", ")}`,
            ...describeLinks(sprite),
            `Tags: ${sprite.tags.map((tag) => `"${tag.name}" ${tag.fromFrame}..${tag.toFrame}${tag.direction && tag.direction !== "forward" ? ` (${tag.direction})` : ""}`).join(", ") || "none"}`,
            `Slices: ${sprite.slices.map(describeSlice).join("; ") || "none"}`,
            ...(sprite.tilesets.length > 0
              ? [`Tilesets: ${sprite.tilesets.map(describeTileset).join("; ")}`]
              : []),
            `Palette (index, grid ${mode === "compact" ? "character" : "cell"}, colour):`,
            ...palette,
            `History: ${session.getHistory().length} transactions, latest seq ${session.getSeq()}.`,
            editorUrl
              ? `The user can watch and edit this canvas at ${editorUrl}`
              : "No editor is being served for this document.",
          ].join("\n"),
        );
      }),
  );

  server.registerTool(
    "get_selection",
    {
      title: "Get the user's selection",
      description:
        'What the user is working on in the editor right now: the layer and frame they have open, the colour they are painting with, and the region they have selected, with its pixels. Call this when they say "this", "here" or "the selected part".',
      inputSchema: {},
      annotations: { readOnlyHint: true },
    },
    () =>
      respond(() => {
        const presence = session.getPresence();
        if (!presence) {
          return text(
            "No editor is open, so there is no selection. Ask the user to open the editor, or to tell you the region.",
          );
        }
        const sprite = session.getSprite();
        const lines = [
          `Active layer: ${presence.layer}. Active frame: ${presence.frame}. Painting with ${sprite.colorMode === "indexed" ? `palette index ${presence.color}` : rgbaToHex(presence.color)}.`,
        ];
        if (!presence.selection) {
          lines.push("Nothing is selected.");
          return text(lines.join("\n"));
        }
        const { rect, grid } = readRegion(
          sprite,
          { layer: presence.layer, frame: presence.frame },
          presence.selection,
        );
        lines.push(
          `Selection: ${describeRect(rect)} (x ${rect.x}, y ${rect.y}, width ${rect.width}, height ${rect.height}).`,
          "Pass clipToSelection: true to a drawing tool to change nothing outside it.",
          formatSpriteGrid(sprite, grid, rect),
        );
        const { selection } = presence;
        if (selection.mask) {
          lines.push(
            "The selection is not that whole box. Only the pixels marked # below are in it, and clipToSelection keeps to them:",
          );
          const gutter = String(rect.y + rect.height - 1).length;
          for (let y = rect.y; y < rect.y + rect.height; y++) {
            let row = "";
            for (let x = rect.x; x < rect.x + rect.width; x++) {
              row += isInClip(selection, x, y) ? "#" : "-";
            }
            lines.push(`${String(y).padStart(gutter)}  ${row}`);
          }
        }
        return text(lines.join("\n"));
      }),
  );

  server.registerTool(
    "new_sprite",
    {
      title: "New sprite",
      description:
        "Starts an empty sprite of the given size and palette. Where the editor has tabs it opens in a new tab in front, and the other documents stay as they are; otherwise it replaces the document and its history.",
      inputSchema: {
        name: z.string().min(1).max(80).optional(),
        width: z.number().int().min(1).max(MAX_SPRITE_SIZE),
        height: z.number().int().min(1).max(MAX_SPRITE_SIZE),
        palette: z
          .array(z.string())
          .min(1)
          .max(255)
          .describe(
            'Colours as "#rrggbb", in order: the first becomes index 1. Index 0 is always transparent. Up to 61 colours keeps the one-character text grid.',
          ),
        colorMode: z
          .enum(COLOR_MODES as [ColorMode, ...ColorMode[]])
          .optional()
          .describe(
            "indexed (default): pixels are palette indices. rgb: pixels hold any colour and the palette is just swatches. grayscale: like rgb, in greys.",
          ),
      },
      annotations: { destructiveHint: true },
    },
    ({ name, width, height, palette, colorMode }) =>
      respond(() => {
        const sprite = createSprite({
          id: crypto.randomUUID(),
          name: name ?? "Untitled",
          width,
          height,
          palette,
          colorMode,
        });
        const tab = options.documents
          ? ` in a new tab, ${options.documents.open(sprite)}`
          : "";
        if (!options.documents) {
          session.reset(sprite);
        }
        return text(
          `Created an empty ${width}x${height} sprite${tab} with ${palette.length} colours (indices 1..${palette.length}).`,
        );
      }),
  );

  server.registerTool(
    "read_pixels",
    {
      title: "Read pixels",
      description:
        "Returns a region of one layer as a text grid with a palette legend and coordinate rulers. This reads a single layer, not the composite; use screenshot to see the composite.",
      inputSchema: { ...regionShape, layer: layerSchema, frame: frameSchema },
      annotations: { readOnlyHint: true },
    },
    ({ layer, frame, ...region }) =>
      respond(() => {
        const sprite = session.getSprite();
        const target = resolveTarget(sprite, layer, frame);
        const { rect, grid } = readRegion(
          sprite,
          target,
          resolveRegion(sprite, region),
        );
        return text(
          `Layer ${target.layer}, frame ${target.frame}, ${describeRect(rect)}\n${formatSpriteGrid(sprite, grid, rect)}`,
        );
      }),
  );

  server.registerTool(
    "screenshot",
    {
      title: "Screenshot",
      description:
        "Renders a frame (all visible layers) as an enlarged PNG with a pixel grid and coordinate labels, so you can see what you drew. With compareTo, pixels that differ from that frame are outlined in cyan. For several frames at once, use contact_sheet.",
      inputSchema: {
        ...regionShape,
        frame: frameSchema,
        grid: z
          .boolean()
          .optional()
          .describe(
            "Grid lines and coordinate labels. Defaults to true; pass false to judge the art itself.",
          ),
        compareTo: z
          .string()
          .optional()
          .describe(
            "Another frame id, such as the previous frame: outlines the pixels that differ from it.",
          ),
      },
      annotations: { readOnlyHint: true },
    },
    ({ frame, grid, compareTo, ...region }) =>
      respond(() => {
        const sprite = session.getSprite();
        const frameId = frame ?? sprite.frames[0].id;
        const { image, caption } = screenshotContent(sprite, {
          frame: frameId,
          rect: resolveRegion(sprite, region),
          grid,
          changed:
            compareTo === undefined
              ? undefined
              : diffMask(sprite, compareTo, frameId),
        });
        const comparison =
          compareTo === undefined
            ? ""
            : ` Cyan outlines mark pixels that differ from ${compareTo}.`;
        return {
          content: [image, { type: "text", text: caption + comparison }],
        };
      }),
  );
}
