import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { Actor } from "@motif/core";
import type { Session } from "@motif/session";
import { registerAnimationTools } from "./tools/animation-tools";
import { registerDrawTools } from "./tools/draw-tools";
import {
  type ProjectFileAccess,
  registerExportTools,
} from "./tools/export-tools";
import { registerHistoryTools } from "./tools/history-tools";
import { registerImportTools } from "./tools/import-tools";
import { registerReadTools } from "./tools/read-tools";
import { registerStructureTools } from "./tools/structure-tools";
import { registerTilesetTools } from "./tools/tileset-tools";
import { registerTransformTools } from "./tools/transform-tools";

export interface MotifMcpOptions {
  session: Session;
  /** Who this connection's edits are attributed to. Called per tool call. */
  actor: () => Actor;
  /** Where the human can watch the canvas, if an editor is being served. */
  editorUrl?: string;
  /** Reported to agents as the server version. */
  version?: string;
  /** Enables export and open_file. Omit where there is no project on disk. */
  files?: ProjectFileAccess;
}

const INSTRUCTIONS = `Motif is a pixel-art and sprite-animation editor. The user may be watching the same canvas live in a browser, and sees every change you make as it happens.

Conventions
- Coordinates are sprite pixels. Origin is the top-left pixel; x grows right, y grows down.
- Colours are palette indices. 0 is transparent. Call get_document for the palette. In an rgb or grayscale sprite an index paints that swatch's colour, and a "#rrggbb" or "#rrggbbaa" string paints any colour.
- Pixels are read and written as a text grid, one character per pixel: "." is transparent, "1"-"9" are indices 1-9, "a"-"z" are 10-35, "A"-"Z" are 36-61. The character "0" is never used.
- Layers and frames have ids such as "L1" and "F1". While a sprite has one of each you can leave them out; once it has more, say which you mean.

How to work
1. get_document to see the size, palette, layers and frames. To change the canvas size and keep the drawing, resize_canvas; to start over at a new size, new_sprite (this replaces the whole document). For more colours, edit_palette.
2. paint_grid for anything detailed, draw for lines, rectangles, ellipses, fills and single pixels.
3. screenshot to look at the result, then correct it. Do not assume a drawing looks right without looking.
4. If something is in the wrong place or the wrong colour, transform it rather than repainting.
5. read_pixels when you need exact values for a region before editing it.
6. To animate: edit_frames to add a frame as a copy of the previous one, change only what moves, and tag the run of frames. Then contact_sheet to see every frame at once with what changed outlined, and analyze to catch stray pixels, frames that are identical by mistake, or a character sliding. Fix, and look again.
7. When the user says "this part" or "here", get_selection tells you which layer, frame and region they mean; pass clipToSelection: true so nothing outside it changes.
8. export to write PNGs, a sprite sheet or a GIF into the user's project, or an .aseprite file to keep editing elsewhere. With remember: true the export is kept in the document, so it can be re-run after later edits by export with no arguments, or \`motif export\` in a terminal or build script.
9. open_file brings in an existing .aseprite, .pxo or .png file. A PNG sprite sheet is cut into frames by the frame data .json beside it, or by a frame size you give.

Every change is one step in the user's activity list, attributed to you, and they can revert it. Give it a short label that says what it is, such as "slime outline".`;

export function createMotifMcpServer(options: MotifMcpOptions): McpServer {
  const server = new McpServer(
    { name: "motif", version: options.version ?? "0.0.0-dev" },
    { instructions: INSTRUCTIONS },
  );
  registerReadTools(server, options);
  registerDrawTools(server, options);
  registerTransformTools(server, options);
  registerStructureTools(server, options);
  registerTilesetTools(server, options);
  registerHistoryTools(server, options);
  registerAnimationTools(server, options);
  const { files } = options;
  if (files) {
    registerExportTools(server, { ...options, files });
    registerImportTools(server, { ...options, files });
  }
  return server;
}
