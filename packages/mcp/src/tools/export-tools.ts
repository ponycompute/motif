import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import {
  buildSpriteSheet,
  encodePng,
  requireScale,
  scaleNearest,
} from "@motif/codecs";
import { flattenFrame, MotifError } from "@motif/core";
import { z } from "zod";
import type { MotifMcpOptions } from "../server";
import { respond, text } from "./shared";

/** Where exported files go. Supplied by whoever hosts the server, since only they know the disk. */
export interface ExportFiles {
  /** Writes a file at a path relative to the project and returns the absolute path written. */
  write(relativePath: string, bytes: Uint8Array): Promise<string>;
}

export function registerExportTools(
  server: McpServer,
  options: MotifMcpOptions & { files: ExportFiles },
): void {
  const { session, files } = options;

  server.registerTool(
    "export",
    {
      title: "Export to the project",
      description:
        'Writes the sprite into the user\'s project as game-ready files. "png" writes one frame. "spritesheet" writes every frame (or one tag\'s frames) in a single PNG plus a .json next to it with frame rectangles, durations and tags, in the layout Aseprite exports and most engines read. Existing files at the path are overwritten.',
      inputSchema: {
        format: z.enum(["png", "spritesheet"]),
        path: z
          .string()
          .min(1)
          .describe(
            'Path relative to the project root, ending in .png, such as "assets/knight.png".',
          ),
        scale: z
          .number()
          .int()
          .min(1)
          .max(64)
          .optional()
          .describe(
            "Whole-number enlargement. Defaults to 1, which is what engines usually want.",
          ),
        frame: z
          .string()
          .optional()
          .describe(
            "png only: the frame to export. Defaults to the first frame.",
          ),
        tag: z
          .string()
          .optional()
          .describe("spritesheet only: export just this tag's frames."),
        columns: z
          .number()
          .int()
          .min(1)
          .optional()
          .describe(
            "spritesheet only: frames per row. Defaults to a single row.",
          ),
      },
    },
    ({ format, path, scale, frame, tag, columns }) =>
      respond(async () => {
        if (!path.toLowerCase().endsWith(".png")) {
          throw new MotifError(
            "invalid_argument",
            `The path must end in .png; got "${path}".`,
          );
        }
        const sprite = session.getSprite();
        if (format === "png") {
          const factor = requireScale(scale);
          const frameId = frame ?? sprite.frames[0].id;
          const rgba = scaleNearest(
            flattenFrame(sprite, frameId),
            sprite.width,
            sprite.height,
            factor,
          );
          const written = await files.write(
            path,
            encodePng(rgba, sprite.width * factor, sprite.height * factor),
          );
          return text(
            `Wrote frame ${frameId} as a ${sprite.width * factor}x${sprite.height * factor} PNG to ${written}`,
          );
        }
        const imageName = path.split("/").pop() ?? path;
        const sheet = buildSpriteSheet(sprite, {
          scale,
          tag,
          columns,
          imageName,
        });
        const image = await files.write(
          path,
          encodePng(sheet.rgba, sheet.width, sheet.height),
        );
        const metadata = await files.write(
          `${path.slice(0, -4)}.json`,
          new TextEncoder().encode(
            `${JSON.stringify(sheet.metadata, null, 2)}\n`,
          ),
        );
        return text(
          `Wrote ${sheet.metadata.frames.length} frames as a ${sheet.width}x${sheet.height} sprite sheet to ${image}\nFrame data: ${metadata}`,
        );
      }),
  );
}
