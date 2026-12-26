import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import {
  DEFAULT_RESTORE_MAX_COLORS,
  decodePng,
  type GridRestoreOptions,
  type ImportResult,
  importFile,
  looksLikeFrameData,
  type SheetSlicing,
} from "@motif/codecs";
import { MAX_SPRITE_SIZE, MotifError, referenceLayerOps } from "@motif/core";
import { z } from "zod";
import type { MotifMcpOptions } from "../server";
import type { ProjectFileAccess } from "./export-tools";
import { describeCommit, respond, taskSchema, text } from "./shared";

interface SheetArguments {
  frameWidth?: number;
  frameHeight?: number;
  frameCount?: number;
  frameData?: string;
}

/**
 * Works out how to cut a PNG into frames: by the frame size given, else by the frame data
 * named, else by a .json of frame data beside the image. Returns what was used, for the reply.
 */
async function sheetSlicing(
  files: ProjectFileAccess,
  path: string,
  { frameWidth, frameHeight, frameCount, frameData }: SheetArguments,
): Promise<{ slicing: SheetSlicing; from: string } | undefined> {
  if (frameWidth !== undefined || frameHeight !== undefined) {
    if (frameWidth === undefined || frameHeight === undefined) {
      throw new MotifError(
        "invalid_argument",
        "A sprite sheet needs both frameWidth and frameHeight.",
      );
    }
    if (frameData !== undefined) {
      throw new MotifError(
        "invalid_argument",
        "Give either a frame size or frameData, not both.",
      );
    }
    return {
      slicing: { frameWidth, frameHeight, frameCount },
      from: `${frameWidth}x${frameHeight} frames`,
    };
  }
  if (frameCount !== undefined) {
    throw new MotifError(
      "invalid_argument",
      "frameCount goes with frameWidth and frameHeight.",
    );
  }
  const decode = (bytes: Uint8Array) => new TextDecoder().decode(bytes);
  if (frameData !== undefined) {
    return {
      slicing: { frameData: decode(await files.read(frameData)) },
      from: `the frame data in ${frameData}`,
    };
  }
  if (!path.toLowerCase().endsWith(".png")) {
    return undefined;
  }
  const beside = `${path.slice(0, -4)}.json`;
  let found: string;
  try {
    found = decode(await files.read(beside));
  } catch {
    // Usually there is no such file. Whatever the reason, the image still opens on its own.
    return undefined;
  }
  return looksLikeFrameData(found)
    ? { slicing: { frameData: found }, from: `the frame data in ${beside}` }
    : undefined;
}

interface RestoreArguments {
  restoreGrid?: boolean;
  pixelSize?: number;
  targetWidth?: number;
  targetHeight?: number;
  maxColors?: number;
  transparentBackground?: boolean;
}

/** The grid restore asked for, or undefined; its options make sense only with restoreGrid. */
function restoreOptions({
  restoreGrid,
  ...options
}: RestoreArguments): GridRestoreOptions | undefined {
  const given = Object.entries(options)
    .filter(([, value]) => value !== undefined)
    .map(([name]) => name);
  if (!restoreGrid) {
    if (given.length > 0) {
      throw new MotifError(
        "invalid_argument",
        `${given.join(", ")} ${given.length === 1 ? "goes" : "go"} with restoreGrid: true.`,
      );
    }
    return undefined;
  }
  return options;
}

function restoredLine(path: string, result: ImportResult): string {
  const { sprite, restored } = result;
  if (!restored) {
    return "";
  }
  const background =
    restored.background === "checkerboard"
      ? " The painted checkerboard background was made transparent."
      : restored.background
        ? ` The background (${restored.background}) was made transparent.`
        : "";
  return `Restored the pixel grid of ${path}: ${restored.sourceWidth}x${restored.sourceHeight} screen pixels became ${sprite.width}x${sprite.height} art pixels, ${restored.pixelSize.toFixed(1)} screen pixels each (confidence ${restored.confidence.toFixed(2)}).${background} Look at a screenshot to check it.`;
}

export function registerImportTools(
  server: McpServer,
  options: MotifMcpOptions & { files: ProjectFileAccess },
): void {
  const { session, files } = options;

  server.registerTool(
    "open_file",
    {
      title: "Open an Aseprite, Pixelorama, PNG or GIF file",
      description: [
        "Opens a sprite read from a file in the project. Where the editor has tabs it opens in a new tab in front and the other documents stay as they are; otherwise it replaces the document and its history, so confirm with the user first if they have unsaved work. Anything that could not be carried over exactly is listed in the reply.",
        ".aseprite, .ase and .pxo files bring their layers, frames, durations, tags and palette.",
        "A .png is one image on one layer. To open it as a sprite sheet, with one frame per cell, give frameWidth and frameHeight. A sheet with a .json of frame data beside it (as Aseprite, Motif's own export and most packers write) is cut by that data without being asked, which also brings frame durations and tags; frameData names such a file kept elsewhere. A .gif, or an animated .png, opens as an animation: one layer, one frame per frame of the file, with its durations.",
        "restoreGrid: true is for a PNG or GIF that shows pixel art drawn larger than its pixels, such as an AI-generated image or an upscaled screenshot, where each art pixel is a blurry, uneven block of screen pixels. Motif finds the grid and opens the art at one pixel per art pixel, with similar colours merged. If you know the art's size, give pixelSize or targetWidth and targetHeight; otherwise it is found. For an animation laid out as a sheet, also give frameWidth and frameHeight in the image's own pixels: every frame then shares one grid and palette, and targetWidth and targetHeight mean one frame's size. A GIF or animated PNG is restored the same way, its frames sharing one grid and palette, with no frame size needed.",
      ].join(" "),
      inputSchema: {
        path: z
          .string()
          .min(1)
          .describe(
            'Path relative to the project root, such as "art/hero.aseprite" or "assets/hero.png".',
          ),
        frameWidth: z
          .number()
          .int()
          .min(1)
          .max(MAX_SPRITE_SIZE)
          .optional()
          .describe(
            "PNG sprite sheet: width of one frame in pixels. Needs frameHeight.",
          ),
        frameHeight: z
          .number()
          .int()
          .min(1)
          .max(MAX_SPRITE_SIZE)
          .optional()
          .describe("PNG sprite sheet: height of one frame in pixels."),
        frameCount: z
          .number()
          .int()
          .min(1)
          .optional()
          .describe(
            "With frameWidth and frameHeight: how many cells to take, left to right then top to bottom. Defaults to all of them except empty cells at the end.",
          ),
        frameData: z
          .string()
          .min(1)
          .optional()
          .describe(
            'PNG sprite sheet: path of its frame data .json, when that is not beside the image under the same name. Such as "assets/hero-frames.json".',
          ),
        restoreGrid: z
          .boolean()
          .optional()
          .describe(
            "PNG or GIF of pixel art drawn larger than its pixels (AI-generated, upscaled): restore it to one pixel per art pixel.",
          ),
        pixelSize: z
          .number()
          .positive()
          .optional()
          .describe(
            "With restoreGrid: screen pixels per art pixel, when known. May be fractional, such as 12.5.",
          ),
        targetWidth: z
          .number()
          .int()
          .min(1)
          .max(MAX_SPRITE_SIZE)
          .optional()
          .describe(
            "With restoreGrid: the art's width in art pixels, when known. Needs targetHeight; wins over pixelSize.",
          ),
        targetHeight: z
          .number()
          .int()
          .min(1)
          .max(MAX_SPRITE_SIZE)
          .optional()
          .describe("With restoreGrid: the art's height in art pixels."),
        maxColors: z
          .number()
          .int()
          .min(1)
          .max(255)
          .optional()
          .describe(
            `With restoreGrid: most colours to keep. Defaults to ${DEFAULT_RESTORE_MAX_COLORS}.`,
          ),
        transparentBackground: z
          .boolean()
          .optional()
          .describe(
            "With restoreGrid: make the background see-through, as generated images usually have a solid one. The colour filling most of the edge is cleared from the edge inwards; the same colour inside the art stays. A grey checkerboard painted where transparency should be is cleared the same way. Empty edges are trimmed either way, unless a resolution is given.",
          ),
      },
      annotations: { destructiveHint: true },
    },
    ({
      path,
      restoreGrid,
      pixelSize,
      targetWidth,
      targetHeight,
      maxColors,
      transparentBackground,
      ...sheet
    }) =>
      respond(async () => {
        const restore = restoreOptions({
          restoreGrid,
          pixelSize,
          targetWidth,
          targetHeight,
          maxColors,
          transparentBackground,
        });
        if (restore && sheet.frameData !== undefined) {
          throw new MotifError(
            "invalid_argument",
            "A sheet whose pixel grid is restored is cut by a frame size, not by frame data: give frameWidth and frameHeight in the image's own pixels.",
          );
        }
        const bytes = await files.read(path);
        // A restored sheet is cut by a frame size only; a .json beside it describes the image
        // as it is, not the restored art.
        const cut =
          restore && sheet.frameWidth === undefined
            ? undefined
            : await sheetSlicing(files, path, sheet);
        const result = importFile(path, bytes, cut?.slicing, restore);
        const { sprite, warnings } = result;
        const tab = options.documents?.open(sprite);
        if (!tab) {
          session.reset(sprite);
        }
        const restoredText = restoredLine(path, result);
        const lines = [
          ...(restoredText ? [restoredText] : []),
          `Opened ${path}${tab ? ` in a new tab, ${tab}` : ""}${cut ? `, cut into frames by ${cut.from}` : ""}: ${sprite.width}x${sprite.height}, ${sprite.layers.length} layers, ${sprite.frames.length} frames, ${sprite.tags.length} tags, ${sprite.palette.colors.length - 1} colours. Call get_document for the details.`,
        ];
        if (warnings.length > 0) {
          lines.push(
            "Not carried over exactly:",
            ...warnings.map((warning) => `- ${warning}`),
          );
        }
        return text(lines.join("\n"));
      }),
  );

  server.registerTool(
    "add_reference_image",
    {
      title: "Add a reference image",
      description:
        "Puts a PNG from the project on a new reference layer at the top, scaled to fit the canvas and centred, on every frame. A reference layer is for tracing or comparing: the editor shows it, but exports, screenshots and analysis leave it out. Read it with read_pixels on that layer. In an indexed sprite each pixel becomes the nearest palette colour; an rgb sprite keeps the picture's colours. Hide or remove the layer when done.",
      inputSchema: {
        path: z
          .string()
          .min(1)
          .describe(
            'A .png relative to the project root, such as "refs/knight.png".',
          ),
        name: z.string().min(1).max(80).optional(),
        task: taskSchema,
      },
    },
    ({ path, name, task }) =>
      respond(async () => {
        if (!path.toLowerCase().endsWith(".png")) {
          throw new MotifError(
            "invalid_argument",
            `A reference image must be a .png; got "${path}".`,
          );
        }
        const image = decodePng(await files.read(path));
        const sprite = session.getSprite();
        const layer = `L${sprite.nextLayerNumber}`;
        const transaction = session.submit(options.actor(), {
          task,
          label: `Add reference ${path}`,
          ops: referenceLayerOps(sprite, image, name ?? "Reference"),
        });
        return text(
          `${describeCommit(transaction)} ${path} (${image.width}x${image.height}) is now reference layer ${layer}, fitted to the ${sprite.width}x${sprite.height} canvas.`,
        );
      }),
  );
}
