import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import {
  importFile,
  looksLikeFrameData,
  type SheetSlicing,
} from "@motif/codecs";
import { MAX_SPRITE_SIZE, MotifError } from "@motif/core";
import { z } from "zod";
import type { MotifMcpOptions } from "../server";
import type { ProjectFileAccess } from "./export-tools";
import { respond, text } from "./shared";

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

export function registerImportTools(
  server: McpServer,
  options: MotifMcpOptions & { files: ProjectFileAccess },
): void {
  const { session, files } = options;

  server.registerTool(
    "open_file",
    {
      title: "Open an Aseprite, Pixelorama or PNG file",
      description: [
        "Replaces the document with a sprite read from a file in the project. The current drawing and its history are discarded, so confirm with the user first if they have unsaved work. Anything that could not be carried over exactly is listed in the reply.",
        ".aseprite, .ase and .pxo files bring their layers, frames, durations, tags and palette.",
        "A .png is one image on one layer. To open it as a sprite sheet, with one frame per cell, give frameWidth and frameHeight. A sheet with a .json of frame data beside it (as Aseprite, Motif's own export and most packers write) is cut by that data without being asked, which also brings frame durations and tags; frameData names such a file kept elsewhere.",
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
      },
      annotations: { destructiveHint: true },
    },
    ({ path, ...sheet }) =>
      respond(async () => {
        const bytes = await files.read(path);
        const cut = await sheetSlicing(files, path, sheet);
        const { sprite, warnings } = importFile(path, bytes, cut?.slicing);
        session.reset(sprite);
        const lines = [
          `Opened ${path}${cut ? `, cut into frames by ${cut.from}` : ""}: ${sprite.width}x${sprite.height}, ${sprite.layers.length} layers, ${sprite.frames.length} frames, ${sprite.tags.length} tags, ${sprite.palette.colors.length - 1} colours. Call get_document for the details.`,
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
}
