import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { Actor } from "@motif/core";
import type { Session, Workspace } from "@motif/session";
import { registerAdjustTools } from "./tools/adjust-tools";
import { registerAnimationTools } from "./tools/animation-tools";
import { registerDocumentTools } from "./tools/document-tools";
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

/** The project's tabs, where there are several documents. */
export type DocumentTabs = Pick<
  Workspace,
  "list" | "activeId" | "open" | "switchTo"
>;

export interface MotifMcpOptions {
  /** The document in front; with `documents`, whichever tab that is. */
  session: Session;
  /** Lets agents see and switch tabs, and open new documents beside the others. */
  documents?: DocumentTabs;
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
1. get_document to see the size, palette, layers and frames. To change the canvas size and keep the drawing, resize_canvas; to start something new, new_sprite. For more colours, edit_palette.
   The user may have several documents open as tabs. Every tool works on the tab in front, which the user is looking at; list_documents shows the tabs and switch_document brings another to the front. new_sprite and open_file open a new tab and bring it to the front.
2. paint_grid for anything detailed, draw for lines, rectangles, ellipses, fills and single pixels.
3. screenshot to look at the result, then correct it. Do not assume a drawing looks right without looking.
4. If something is in the wrong place or the wrong colour, transform it rather than repainting. transform also draws outlines. To shift colours to another hue, or make them duller, darker or lighter, adjust_colors.
5. read_pixels when you need exact values for a region before editing it.
6. To animate: edit_frames to add a frame as a copy of the previous one, change only what moves, and tag the run of frames. Then contact_sheet to see every frame at once with what changed outlined, and analyze to catch stray pixels, frames that are identical by mistake, or a character sliding. Fix, and look again.
7. When the user says "this part" or "here", get_selection tells you which layer, frame and region they mean; pass clipToSelection: true so nothing outside it changes.
8. export to write PNGs, a sprite sheet or a GIF into the user's project, or an .aseprite file to keep editing elsewhere. With remember: true the export is kept in the document, so it can be re-run after later edits by export with no arguments, or \`motif export\` in a terminal or build script.
9. open_file brings in an existing .aseprite, .pxo or .png file. A PNG sprite sheet is cut into frames by the frame data .json beside it, or by a frame size you give.

Every change is one step in the user's activity list, attributed to you, and they can revert it. Give it a short label that says what it is, such as "slime outline". Also give every edit you make for one request the same task text, such as "blue cape", so the user can revert the whole request in one step.`;

export function createMotifMcpServer(options: MotifMcpOptions): McpServer {
  const server = new McpServer(
    { name: "motif", version: options.version ?? "0.0.0-dev" },
    { instructions: INSTRUCTIONS },
  );
  registerReadTools(server, options);
  if (options.documents) {
    registerDocumentTools(server, options.documents);
  }
  registerDrawTools(server, options);
  registerTransformTools(server, options);
  registerAdjustTools(server, options);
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
