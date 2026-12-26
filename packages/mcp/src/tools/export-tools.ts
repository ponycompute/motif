import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { renderExport } from "@motif/codecs";
import {
  describeExportTarget,
  type ExportTarget,
  MotifError,
} from "@motif/core";
import { z } from "zod";
import type { MotifMcpOptions } from "../server";
import { describeCommit, respond, taskSchema, text } from "./shared";

/** The user's project on disk. Supplied by whoever hosts the server, since only they know where it is. */
export interface ProjectFileAccess {
  /** Writes a file at a path relative to the project and returns the absolute path written. */
  write(relativePath: string, bytes: Uint8Array): Promise<string>;
  /** Reads a file at a path relative to the project. */
  read(relativePath: string): Promise<Uint8Array>;
}

async function writeExport(
  files: ProjectFileAccess,
  rendered: ReturnType<typeof renderExport>,
): Promise<string> {
  const written: string[] = [];
  for (const file of rendered.files) {
    written.push(await files.write(file.path, file.bytes));
  }
  return `Wrote ${rendered.summary}: ${written.join(", ")}`;
}

export function registerExportTools(
  server: McpServer,
  options: MotifMcpOptions & { files: ProjectFileAccess },
): void {
  const { session, files, actor } = options;

  server.registerTool(
    "export",
    {
      title: "Export to the project",
      description: [
        "Writes the sprite into the user's project as game-ready files, overwriting what is at the path.",
        '"png" writes one frame. "spritesheet" writes the frames (all, or one tag\'s) in one PNG plus a .json beside it with frame rectangles, durations and tags, in the layout Aseprite exports and most engines read; Phaser loads it with load.aseprite and anims.createFromAseprite. "gif" writes a looping animated GIF to preview or share. "aseprite" writes the whole sprite (every layer, frame and tag, and the palette) as an .aseprite file to keep editing in Aseprite or other tools that open it. "tileset" writes a tileset\'s tiles in one PNG grid (tile n at cell n - 1) plus a .json with the tile size and every tilemap layer\'s grid of tile numbers, for building levels in an engine.',
        "Pass remember: true to save the export in the document, so that calling export with no arguments, or `motif export` in a terminal or build script, writes it again after later edits.",
        "Call with no arguments to re-run every remembered export. Pass a path and forget: true to stop remembering one.",
      ].join(" "),
      inputSchema: {
        format: z
          .enum(["png", "spritesheet", "gif", "aseprite", "tileset"])
          .optional()
          .describe(
            "Leave out (with no path) to re-run the remembered exports.",
          ),
        path: z
          .string()
          .min(1)
          .optional()
          .describe(
            'Path relative to the project root, ending in .png (.gif for "gif", .aseprite for "aseprite"), such as "assets/knight.png".',
          ),
        scale: z
          .number()
          .int()
          .min(1)
          .max(64)
          .optional()
          .describe(
            "Whole-number enlargement. Defaults to 1, which is what engines usually want. Not used by aseprite.",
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
          .describe("spritesheet and gif: export just this tag's frames."),
        columns: z
          .number()
          .int()
          .min(1)
          .optional()
          .describe(
            "spritesheet: frames per row, defaulting to a single row. tileset: tiles per row, defaulting to a near-square grid.",
          ),
        trim: z
          .boolean()
          .optional()
          .describe(
            "spritesheet only: cut each frame down to its drawn pixels. The JSON's spriteSourceSize says where it sat in the full frame.",
          ),
        padding: z
          .number()
          .int()
          .min(0)
          .max(64)
          .optional()
          .describe(
            "spritesheet only: transparent pixels between frames and around the edge, which stops texture bleeding in engines.",
          ),
        layout: z
          .enum(["rows", "packed"])
          .optional()
          .describe(
            'spritesheet only: "rows" (the default, `columns` per row) or "packed" into a near-square sheet, best with trim.',
          ),
        mergeDuplicates: z
          .boolean()
          .optional()
          .describe(
            "spritesheet only: frames that look the same are stored once and share a rectangle in the JSON.",
          ),
        splitLayers: z
          .boolean()
          .optional()
          .describe(
            'spritesheet only: one cell per visible layer per frame, named "<sprite> (<layer>) <n>", for engines that animate layers separately.',
          ),
        tileset: z
          .string()
          .optional()
          .describe(
            'tileset only: which tileset, such as "T1". Defaults to the first.',
          ),
        remember: z
          .boolean()
          .optional()
          .describe("Also save this export in the document to re-run later."),
        forget: z
          .boolean()
          .optional()
          .describe("With path: stop remembering that export. Writes nothing."),
        task: taskSchema,
      },
    },
    ({
      format,
      path,
      scale,
      frame,
      tag,
      columns,
      trim,
      padding,
      layout,
      mergeDuplicates,
      splitLayers,
      tileset,
      remember,
      forget,
      task,
    }) =>
      respond(async () => {
        const sprite = session.getSprite();
        if (forget) {
          if (!path) {
            throw new MotifError(
              "invalid_argument",
              "forget needs the path of the remembered export.",
            );
          }
          const transaction = session.submit(actor(), {
            task,
            label: `Forget export ${path}`,
            ops: [{ type: "remove_export_target", path }],
          });
          return text(
            `${describeCommit(transaction)} No longer exporting to ${path}.`,
          );
        }

        if (format === undefined) {
          const saved = path
            ? sprite.exportTargets.filter((target) => target.path === path)
            : sprite.exportTargets;
          if (saved.length === 0) {
            throw new MotifError(
              "invalid_argument",
              path
                ? `Nothing is remembered for "${path}". Give a format to export there.`
                : 'No exports are remembered yet. Give a format and path, with remember: true to keep it, such as { format: "spritesheet", path: "assets/hero.png", remember: true }.',
            );
          }
          const lines: string[] = [];
          for (const target of saved) {
            lines.push(await writeExport(files, renderExport(sprite, target)));
          }
          return text(lines.join("\n"));
        }

        if (!path) {
          throw new MotifError(
            "invalid_argument",
            'A path is needed to export, such as "assets/hero.png".',
          );
        }
        const requested: ExportTarget = {
          format,
          path,
          scale,
          frame,
          tag,
          columns,
          trim,
          padding,
          layout,
          mergeDuplicates,
          splitLayers,
          tileset,
        };
        const rendered = renderExport(sprite, requested);
        const lines = [await writeExport(files, rendered)];
        if (remember) {
          const transaction = session.submit(actor(), {
            task,
            label: `Remember export ${rendered.target.path}`,
            ops: [{ type: "set_export_target", target: rendered.target }],
          });
          lines.push(
            transaction
              ? `Remembered ${describeExportTarget(rendered.target)}. \`motif export\` or export with no arguments writes it again.`
              : "That export was already remembered.",
          );
        }
        return text(lines.join("\n"));
      }),
  );
}
