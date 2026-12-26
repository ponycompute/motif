import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import {
  decodeRows,
  formatSpriteGrid,
  gridForSprite,
  MAX_TILE_SIZE,
  MotifError,
  type Op,
  type Sprite,
  type Tileset,
  textGridModeFor,
  tileFlips,
  tileId,
  tilemapSize,
  tilesetOfLayer,
} from "@motif/core";
import { z } from "zod";
import type { MotifMcpOptions } from "../server";
import {
  describeCommit,
  frameSchema,
  layerSchema,
  resolveTarget,
  respond,
  taskSchema,
  text,
} from "./shared";

const tilesetId = z.string().describe('Tileset id, such as "T1".');
const tileSide = z.number().int().min(1).max(MAX_TILE_SIZE);

const tilesetAction = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("add"),
    name: z.string().min(1).max(80).optional(),
    tileWidth: tileSide,
    tileHeight: tileSide,
  }),
  z.object({
    type: z.literal("rename"),
    tileset: tilesetId,
    name: z.string().min(1).max(80),
  }),
  z.object({
    type: z.literal("remove"),
    tileset: tilesetId.describe("Only a tileset no tilemap layer uses."),
  }),
  z.object({
    type: z.literal("set_tile"),
    tileset: tilesetId,
    tile: z
      .number()
      .int()
      .min(1)
      .optional()
      .describe(
        "The tile to redraw, which changes it everywhere it is placed. Leave out to add a new tile (it gets the next number).",
      ),
    rows: z
      .array(z.string())
      .min(1)
      .describe(
        'The tile as text rows, tileHeight rows of tileWidth characters, as paint_grid takes them; "." is transparent.',
      ),
  }),
  z.object({
    type: z.literal("place"),
    layer: layerSchema,
    frame: frameSchema,
    cells: z
      .array(
        z.object({
          column: z.number().int().min(0),
          row: z.number().int().min(0),
          tile: z.number().int().min(0).describe("0 empties the cell."),
          flipX: z.boolean().optional().describe("Mirror left to right."),
          flipY: z.boolean().optional().describe("Mirror top to bottom."),
          diagonal: z
            .boolean()
            .optional()
            .describe(
              "Swap x and y first (square tiles only). With flipX it is a quarter turn clockwise, with flipY counter-clockwise.",
            ),
        }),
      )
      .min(1)
      .describe("Grid cells, counted in tiles from the top-left."),
  }),
]);

function tileOps(sprite: Sprite, action: z.infer<typeof tilesetAction>): Op {
  switch (action.type) {
    case "add":
      return {
        type: "add_tileset",
        name: action.name,
        tileWidth: action.tileWidth,
        tileHeight: action.tileHeight,
      };
    case "rename":
      return {
        type: "update_tileset",
        tileset: action.tileset,
        name: action.name,
      };
    case "remove":
      return { type: "remove_tileset", tileset: action.tileset };
    case "set_tile": {
      const tileset = sprite.tilesets.find(
        (candidate) => candidate.id === action.tileset,
      );
      const grid = decodeRows(
        action.rows,
        textGridModeFor(sprite.palette.colors.length),
      );
      if (
        tileset &&
        (grid.width !== tileset.tileWidth || grid.height !== tileset.tileHeight)
      ) {
        throw new MotifError(
          "invalid_argument",
          `Tiles of ${tileset.id} are ${tileset.tileWidth}x${tileset.tileHeight}; the rows are ${grid.width}x${grid.height}.`,
        );
      }
      return {
        type: "set_tile",
        tileset: action.tileset,
        tile: action.tile,
        pixels: Array.from(gridForSprite(sprite, grid).pixels),
      };
    }
    case "place":
      return {
        type: "set_tiles",
        target: resolveTarget(sprite, action.layer, action.frame),
        cells: action.cells,
      };
  }
}

/** "T1 "Ground" 16x16 tiles, 12 tiles (1..11; 0 is empty)". */
export function describeTileset(tileset: Tileset): string {
  const count = tileset.tiles.length - 1;
  return `${tileset.id} "${tileset.name}" ${tileset.tileWidth}x${tileset.tileHeight} px tiles, ${count === 0 ? "no tiles yet" : `tiles 1..${count}`}`;
}

/** A grid cell as text: its tile number, then x, y or d for each flip. */
function describeCell(cell: number): string {
  const { flipX, flipY, diagonal } = tileFlips(cell);
  return `${tileId(cell)}${flipX ? "x" : ""}${flipY ? "y" : ""}${diagonal ? "d" : ""}`;
}

/** The tile numbers of one cel's grid, one line per row. */
function formatTilemap(sprite: Sprite, layer: string, frame: string): string {
  const tileset = tilesetOfLayer(sprite, layer);
  if (!tileset) {
    throw new MotifError(
      "invalid_argument",
      `Layer "${layer}" is not a tilemap layer.`,
    );
  }
  const { columns, rows } = tilemapSize(sprite, tileset);
  const grid = sprite.tilemaps[`${layer}:${frame}`] ?? [];
  const width = String(tileset.tiles.length - 1).length;
  const lines: string[] = [];
  for (let row = 0; row < rows; row++) {
    lines.push(
      grid
        .slice(row * columns, (row + 1) * columns)
        .map((cell) => describeCell(cell).padStart(width + 3))
        .join(" "),
    );
  }
  return `Layer ${layer}, frame ${frame}: ${columns}x${rows} cells of ${describeTileset(tileset)}. Tile numbers by row (0 = empty; x, y and d after a number mark it flipped across x, y or the diagonal):\n${lines.join("\n")}`;
}

export function registerTilesetTools(
  server: McpServer,
  options: MotifMcpOptions,
): void {
  const { session, actor } = options;

  server.registerTool(
    "edit_tilesets",
    {
      title: "Edit tilesets and tilemaps",
      description:
        'Tilesets are same-sized tiles that tilemap layers place on a grid, as game levels are built. Adds, renames or removes tilesets, draws tiles, and places tiles on a tilemap layer\'s grid, as one undoable step. Make a tilemap layer with edit_layers (add with "tileset"). Redrawing a tile changes every place it is used; drawing with the other tools on a tilemap layer edits its tiles the same way.',
      inputSchema: {
        label: z.string().min(1).max(80).optional(),
        task: taskSchema,
        actions: z.array(tilesetAction).min(1),
      },
    },
    ({ label, task, actions }) =>
      respond(() => {
        const sprite = session.getSprite();
        const ops = actions.map((action) => tileOps(sprite, action));
        const transaction = session.submit(actor(), {
          task,
          label: label ?? "Edit tilesets",
          ops,
        });
        const { tilesets } = session.getSprite();
        return text(
          `${describeCommit(transaction)} Tilesets: ${tilesets.map(describeTileset).join("; ") || "none"}.`,
        );
      }),
  );

  server.registerTool(
    "read_tiles",
    {
      title: "Read tiles",
      description:
        "Shows a tileset's tiles as text grids, or with layer (and frame) a tilemap layer's grid of tile numbers.",
      inputSchema: {
        tileset: tilesetId.optional(),
        layer: z
          .string()
          .optional()
          .describe("A tilemap layer, to read its grid instead."),
        frame: frameSchema,
      },
      annotations: { readOnlyHint: true },
    },
    ({ tileset, layer, frame }) =>
      respond(() => {
        const sprite = session.getSprite();
        if (layer !== undefined) {
          const target = resolveTarget(sprite, layer, frame);
          return text(formatTilemap(sprite, target.layer, target.frame));
        }
        const found =
          tileset === undefined && sprite.tilesets.length === 1
            ? sprite.tilesets[0]
            : sprite.tilesets.find((candidate) => candidate.id === tileset);
        if (!found) {
          throw new MotifError(
            "invalid_argument",
            `Say which tileset: ${sprite.tilesets.map((candidate) => candidate.id).join(", ") || "this sprite has none"}.`,
          );
        }
        const tiles = found.tiles.slice(1).map((tile, index) => {
          const pixels =
            sprite.colorMode === "indexed"
              ? Uint8Array.from(tile)
              : Uint32Array.from(tile);
          return `Tile ${index + 1}:\n${formatSpriteGrid(
            sprite,
            {
              width: found.tileWidth,
              height: found.tileHeight,
              pixels,
            },
            { x: 0, y: 0 },
          )}`;
        });
        return text([describeTileset(found), ...tiles].join("\n\n"));
      }),
  );
}
