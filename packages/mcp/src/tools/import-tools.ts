import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { decodeAseprite, decodePxo, type ImportResult } from "@motif/codecs";
import { MotifError } from "@motif/core";
import { z } from "zod";
import type { MotifMcpOptions } from "../server";
import type { ProjectFileAccess } from "./export-tools";
import { respond, text } from "./shared";

/** Picks an importer by file extension. */
export function importFile(path: string, bytes: Uint8Array): ImportResult {
  const fileName = path.split(/[\\/]/).pop() ?? path;
  const name = fileName.replace(/\.[^.]+$/, "") || "Imported";
  const options = { id: crypto.randomUUID(), name };
  const extension = fileName.toLowerCase().split(".").pop();
  switch (extension) {
    case "aseprite":
    case "ase":
      return decodeAseprite(bytes, options);
    case "pxo":
      return decodePxo(bytes, options);
    default:
      throw new MotifError(
        "invalid_argument",
        `Motif can open .aseprite, .ase and .pxo files; "${fileName}" is none of those.`,
      );
  }
}

export function registerImportTools(
  server: McpServer,
  options: MotifMcpOptions & { files: ProjectFileAccess },
): void {
  const { session, files } = options;

  server.registerTool(
    "open_file",
    {
      title: "Open an Aseprite or Pixelorama file",
      description:
        "Replaces the document with a sprite read from a .aseprite, .ase or .pxo file in the project: layers, frames, durations, tags and palette. The current drawing and its history are discarded, so confirm with the user first if they have unsaved work. Anything that could not be carried over exactly is listed in the reply.",
      inputSchema: {
        path: z
          .string()
          .min(1)
          .describe(
            'Path relative to the project root, such as "art/hero.aseprite".',
          ),
      },
      annotations: { destructiveHint: true },
    },
    ({ path }) =>
      respond(async () => {
        const { sprite, warnings } = importFile(path, await files.read(path));
        session.reset(sprite);
        const lines = [
          `Opened ${path}: ${sprite.width}x${sprite.height}, ${sprite.layers.length} layers, ${sprite.frames.length} frames, ${sprite.tags.length} tags, ${sprite.palette.colors.length - 1} colours. Call get_document for the details.`,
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
