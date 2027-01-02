import {
  type Actor,
  BLEND_MODES,
  type BlendMode,
  base64ToPixels,
  CANVAS_ANCHORS,
  type CelKey,
  COLOR_MODES,
  type ColorMode,
  type ExportTarget,
  MAX_SPRITE_SIZE,
  MAX_TILE_SIZE,
  markPixelsChanged,
  type Patch,
  pixelsToBase64,
  type Rect,
  restoreCels,
  restoreStructure,
  type Sprite,
  type SpriteJson,
  type Structure,
  type Task,
  type Transaction,
} from "@motif/core";
import { z } from "zod";
import { CHAT_AGENTS, type ChatEvent, MAX_CHAT_MESSAGE_LENGTH } from "./chat";
import { type Settings, settingsPatchSchema } from "./settings";
import type { DocumentInfo } from "./workspace";

/** The coding agents Motif can connect, by the name `motif install` takes. */
export const AGENT_NAMES = ["claude", "cursor", "codex", "gemini"] as const;
export type AgentName = (typeof AGENT_NAMES)[number];

export const AGENT_LABELS: Record<AgentName, string> = {
  claude: "Claude Code",
  cursor: "Cursor",
  codex: "Codex",
  gemini: "Gemini CLI",
};

const coordinate = z.number().int();
const point = z.object({ x: coordinate, y: coordinate });
const rect = z.object({
  x: coordinate,
  y: coordinate,
  width: coordinate.min(1),
  height: coordinate.min(1),
});
const target = z.object({ layer: z.string(), frame: z.string() });
/** A palette index, or an RGBA word in an rgb or grayscale sprite. */
const color = z.number().int().min(0).max(0xffffffff);
const hexColor = z.string().max(9);
const name = z.string().min(1).max(80);
const canvasSide = z.number().int().min(1).max(MAX_SPRITE_SIZE);

/** Files the editor may open: 32 MiB, as base64. */
export const MAX_OPEN_FILE_BYTES = 32 * 1024 * 1024;
const MAX_OPEN_FILE_BASE64 = Math.ceil(MAX_OPEN_FILE_BYTES / 3) * 4;
/** The .json of frame data that goes with a sprite sheet, as text. */
export const MAX_FRAME_DATA_LENGTH = 4 * 1024 * 1024;

/** How to cut a PNG the user opened into frames: by its frame data, or as an even grid. */
const sheetSlicing = z.union([
  z.object({ frameData: z.string().max(MAX_FRAME_DATA_LENGTH) }),
  z.object({
    frameWidth: canvasSide,
    frameHeight: canvasSide,
    frameCount: z.number().int().min(1).optional(),
  }),
]);
export type SheetSlicing = z.infer<typeof sheetSlicing>;

/**
 * For a PNG of pixel art drawn larger than its pixels: restore it to one pixel per art pixel.
 * The fields match the codecs' GridRestoreOptions.
 */
const gridRestore = z.object({
  pixelSize: z.number().positive().max(1024).optional(),
  maxColors: z.number().int().min(1).max(255).optional(),
  transparentBackground: z.boolean().optional(),
});
export type GridRestoreChoice = z.infer<typeof gridRestore>;

/**
 * What to export and where in the project. The ranges, and whether the tag or frame exists,
 * are checked against the sprite when it is rendered.
 */
const exportTarget = z.object({
  format: z.enum(["png", "spritesheet", "gif", "aseprite", "tileset"]),
  path: z.string().min(1).max(1024),
  scale: z.number().optional(),
  tag: z.string().optional(),
  frame: z.string().optional(),
  columns: z.number().optional(),
  trim: z.boolean().optional(),
  padding: z.number().optional(),
  layout: z.enum(["rows", "packed"]).optional(),
  mergeDuplicates: z.boolean().optional(),
  splitLayers: z.boolean().optional(),
  tileset: z.string().optional(),
}) satisfies z.ZodType<ExportTarget>;

/** The ops an editor client may send. Agents go through MCP instead. */
export const clientOpSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("set_pixels"),
    target,
    pixels: z.array(z.object({ x: coordinate, y: coordinate, color })).min(1),
  }),
  z.object({ type: z.literal("line"), target, from: point, to: point, color }),
  z.object({
    type: z.literal("rect"),
    target,
    rect,
    color,
    filled: z.boolean(),
  }),
  z.object({
    type: z.literal("ellipse"),
    target,
    rect,
    color,
    filled: z.boolean(),
  }),
  z.object({ type: z.literal("fill"), target, at: point, color }),
  z.object({
    type: z.literal("set_palette_color"),
    index: coordinate,
    color: hexColor,
  }),
  z.object({
    type: z.literal("add_palette_colors"),
    colors: z.array(hexColor).min(1).max(255),
  }),
  z.object({
    type: z.literal("set_palette"),
    colors: z.array(hexColor).min(1).max(255),
  }),
  z.object({
    type: z.literal("set_color_mode"),
    mode: z.enum(COLOR_MODES as [ColorMode, ...ColorMode[]]),
  }),
  z.object({
    type: z.literal("add_layer"),
    name: name.optional(),
    index: coordinate.optional(),
    group: z.boolean().optional(),
    parent: z.string().optional(),
    reference: z.boolean().optional(),
    tileset: z.string().optional(),
  }),
  z.object({ type: z.literal("remove_layer"), layer: z.string() }),
  z.object({
    type: z.literal("duplicate_layer"),
    layer: z.string(),
    name: name.optional(),
  }),
  z.object({ type: z.literal("merge_down"), layer: z.string() }),
  z.object({ type: z.literal("merge_group"), layer: z.string() }),
  z.object({
    type: z.literal("update_layer"),
    layer: z.string(),
    name: name.optional(),
    visible: z.boolean().optional(),
    opacity: z.number().min(0).max(1).optional(),
    blendMode: z.enum(BLEND_MODES as [BlendMode, ...BlendMode[]]).optional(),
    reference: z.boolean().optional(),
  }),
  z.object({
    type: z.literal("move_layer"),
    layer: z.string(),
    index: coordinate,
    parent: z.string().nullable().optional(),
  }),
  z.object({
    type: z.literal("add_frame"),
    index: coordinate.optional(),
    copyOf: z.string().optional(),
    linked: z.boolean().optional(),
    durationMs: coordinate.optional(),
  }),
  z.object({ type: z.literal("remove_frame"), frame: z.string() }),
  z.object({
    type: z.literal("link_cels"),
    layer: z.string(),
    frames: z.array(z.string()).min(2).max(256),
  }),
  z.object({
    type: z.literal("unlink_cel"),
    layer: z.string(),
    frame: z.string(),
  }),
  z.object({
    type: z.literal("update_frame"),
    frame: z.string(),
    durationMs: coordinate,
  }),
  z.object({
    type: z.literal("move_frame"),
    frame: z.string(),
    index: coordinate,
  }),
  z.object({
    type: z.literal("set_tag"),
    name,
    rename: name.optional(),
    fromFrame: z.string(),
    toFrame: z.string(),
    direction: z.enum(["forward", "reverse", "pingpong"]).optional(),
  }),
  z.object({ type: z.literal("remove_tag"), name }),
  z.object({
    type: z.literal("set_slice"),
    name,
    rename: name.optional(),
    x: z.number().int().optional(),
    y: z.number().int().optional(),
    width: z.number().int().min(1).optional(),
    height: z.number().int().min(1).optional(),
    center: z
      .object({
        x: z.number().int(),
        y: z.number().int(),
        width: z.number().int().min(1),
        height: z.number().int().min(1),
      })
      .nullable()
      .optional(),
    pivot: z
      .object({ x: z.number().int(), y: z.number().int() })
      .nullable()
      .optional(),
    color: hexColor.optional(),
  }),
  z.object({ type: z.literal("remove_slice"), name }),
  z.object({
    type: z.literal("add_tileset"),
    name: name.optional(),
    tileWidth: z.number().int().min(1).max(MAX_TILE_SIZE),
    tileHeight: z.number().int().min(1).max(MAX_TILE_SIZE),
  }),
  z.object({
    type: z.literal("update_tileset"),
    tileset: z.string(),
    name,
  }),
  z.object({ type: z.literal("remove_tileset"), tileset: z.string() }),
  z.object({
    type: z.literal("set_tile"),
    tileset: z.string(),
    tile: z.number().int().min(1).optional(),
    pixels: z.array(color).max(MAX_TILE_SIZE * MAX_TILE_SIZE),
  }),
  z.object({
    type: z.literal("set_tiles"),
    target,
    cells: z
      .array(
        z.object({
          column: z.number().int().min(0),
          row: z.number().int().min(0),
          tile: z.number().int().min(0),
          flipX: z.boolean().optional(),
          flipY: z.boolean().optional(),
          diagonal: z.boolean().optional(),
        }),
      )
      .min(1)
      .max(65_536),
  }),
  z.object({ type: z.literal("set_sprite_name"), name }),
  z.object({ type: z.literal("remove_export_target"), path: z.string() }),
  z.object({
    type: z.literal("resize_canvas"),
    width: canvasSide,
    height: canvasSide,
    anchor: z.enum(CANVAS_ANCHORS).optional(),
  }),
]);

export const clientMessageSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("submit"),
    /** Echoed back on the result so the client can drop its stroke preview. */
    clientRef: z.string().max(64),
    label: z.string().min(1).max(200),
    ops: z.array(clientOpSchema).min(1),
  }),
  z.object({ type: z.literal("undo") }),
  z.object({ type: z.literal("redo") }),
  z.object({
    type: z.literal("revert"),
    transactionId: z.string(),
    /** Every edit of the same task, in one step. */
    wholeTask: z.boolean().optional(),
  }),
  /** Opens an .aseprite, .ase, .pxo or .png file the user picked, in a new tab. */
  z.object({
    type: z.literal("open_file"),
    name: z.string().min(1).max(255),
    /** The file's bytes, base64. */
    data: z.string().max(MAX_OPEN_FILE_BASE64),
    /** For a PNG that is a sprite sheet. Without it a PNG is one image. */
    sheet: sheetSlicing.optional(),
    /** For a PNG that is pixel art drawn larger, such as an AI-generated image. */
    restore: gridRestore.optional(),
  }),
  /** Opens an empty sprite in a new tab. */
  z.object({
    type: z.literal("new_sprite"),
    name: name.optional(),
    width: canvasSide,
    height: canvasSide,
    /** Take the current tab's palette rather than starting from the default one. */
    keepPalette: z.boolean(),
    frameMs: z.number().int().min(1).max(60_000).optional(),
    /** Indexed when left out. */
    colorMode: z.enum(COLOR_MODES as [ColorMode, ...ColorMode[]]).optional(),
  }),
  /** Brings another open document to the front, for every editor and agent. */
  z.object({ type: z.literal("switch_document"), id: z.string().max(16) }),
  /** Closes a tab; its drawing is discarded. */
  z.object({ type: z.literal("close_document"), id: z.string().max(16) }),
  /** Changes the user's settings; every editor of this daemon gets the result. */
  z.object({ type: z.literal("update_settings"), patch: settingsPatchSchema }),
  /** Asks which agents this project is connected to. */
  z.object({ type: z.literal("agent_status") }),
  /**
   * Connects an agent as `motif install` does: its MCP config and skills, after putting the
   * `motif` command on the PATH where that is missing and this daemon can.
   */
  z.object({ type: z.literal("connect_agent"), agent: z.enum(AGENT_NAMES) }),
  /** Puts the `motif` command on the user's PATH, where the daemon can. */
  z.object({ type: z.literal("install_command") }),
  /** Writes every remembered export into the project now. */
  z.object({ type: z.literal("run_exports") }),
  /** Writes one export into the project, as the user set it up in the export dialog. */
  z.object({
    type: z.literal("export"),
    /** Echoed back on the answer. */
    clientRef: z.string().max(64),
    target: exportTarget,
    /** Also keep it in the document, to run again later. */
    remember: z.boolean(),
    /** Write over files that are already there; without it, they are reported instead. */
    replace: z.boolean(),
  }),
  /** Shows the project folder in the system's file manager. */
  z.object({ type: z.literal("reveal_project") }),
  /** Starts a chat with an agent in this project, ending any other one. */
  z.object({ type: z.literal("chat_start"), agent: z.enum(CHAT_AGENTS) }),
  /** Ends the chat and stops its agent. */
  z.object({ type: z.literal("chat_stop") }),
  z.object({
    type: z.literal("chat_send"),
    text: z.string().trim().min(1).max(MAX_CHAT_MESSAGE_LENGTH),
  }),
  /** Stops the agent's current answer. */
  z.object({ type: z.literal("chat_cancel") }),
  /** Answers the agent's request to use a tool; a null option declines it. */
  z.object({
    type: z.literal("chat_answer"),
    permissionId: z.string().max(64),
    optionId: z.string().max(200).nullable(),
  }),
  /** What the user is looking at, so an agent can be told "fix this". */
  z.object({
    type: z.literal("presence"),
    layer: z.string(),
    frame: z.string(),
    color,
    selection: rect.nullable(),
    /** For a selection that is not its whole box: which pixels are in it, from `encodeMask`. */
    selectionMask: z
      .array(z.number().int().min(0))
      .max(MAX_SPRITE_SIZE * MAX_SPRITE_SIZE + 1)
      .optional(),
  }),
]);

export type ClientMessage = z.infer<typeof clientMessageSchema>;

/** One line of what setting up an agent or the `motif` command is doing, sent as it happens. */
export interface InstallStep {
  /** Under way, written, already as it should be, or what went wrong. */
  kind: "note" | "done" | "kept" | "error";
  text: string;
  /** The file it is about, absolute. */
  file?: string;
}

export type SkillsState = "missing" | "outdated" | "current";

/** Whether each agent is set up to start Motif in this project, and how. */
export interface AgentStatusReport {
  agents: {
    agent: AgentName;
    /** The config file Motif writes for this agent. */
    file: string;
    /** The command the config starts Motif with, or null when Motif is not in it. */
    command: string | null;
    /** The command connecting now would write. */
    expected: string;
    /** Whether the agent has Motif's skills, and whether they are this version's. */
    skills: SkillsState;
  }[];
  /** Motif's MCP server as one command, for agents set up by hand. */
  mcpCommand: string;
  /** Configs start the installed `motif` command rather than npx. */
  usesMotifCommand: boolean;
  /** The `motif` command found in the user's shell, or null when there is none. */
  motifCommand: { path: string; version: string | null } | null;
  /** This daemon can install the `motif` command: it belongs to the desktop app. */
  canInstallCommand: boolean;
}

/** What the activity list shows for one transaction. */
export interface TransactionSummary {
  id: string;
  seq: number;
  actor: Actor;
  label: string;
  kind: Transaction["kind"];
  /** The request it was part of; see Transaction. */
  task?: Task;
  revertOf?: string[];
  /** Which parts of the document it touched. */
  changes: Patch["kind"][];
  changedPixels: number;
  /** Bounding box of the pixels it changed; null when it changed none. */
  bounds: Rect | null;
  /** True while an undo of this edit is in effect. */
  reverted: boolean;
}

export type WirePatch =
  | {
      kind: "pixels";
      celKey: string;
      rect: Rect;
      /** The region's pixels after the transaction, base64. */
      after: string;
    }
  | { kind: "palette"; after: string[] }
  | {
      kind: "structure";
      after: Structure;
      /** `linkedTo` marks a linked cel: it shares the pixels of the cel under that key. */
      celsAdded: { key: string; pixels: string; linkedTo?: string }[];
      celsRemoved: string[];
    };

export type ServerMessage =
  | {
      type: "snapshot";
      sprite: SpriteJson;
      history: TransactionSummary[];
      seq: number;
    }
  | {
      type: "committed";
      transaction: TransactionSummary;
      patches: WirePatch[];
      clientRef?: string;
    }
  /** Sent once on connect: about the daemon the editor is talking to. */
  | {
      type: "hello";
      version: string;
      projectDirectory: string;
      /** This daemon can run an agent chat. */
      chat: boolean;
    }
  /** The open documents, in tab order, and the one in front. Sent on connect and on change. */
  | { type: "tabs"; documents: DocumentInfo[]; active: string }
  | { type: "settings"; settings: Settings }
  | { type: "agent_status"; status: AgentStatusReport }
  /** A step of the setup this client asked for. */
  | { type: "install_step"; step: InstallStep }
  | {
      type: "agent_connected";
      agent: AgentName;
      changed: string[];
      unchanged: string[];
      next: string;
    }
  /** The remembered exports were written; one line per export. */
  | { type: "exported"; lines: string[] }
  /** The export this client asked for was written: the files, relative to the project. */
  | { type: "export_written"; clientRef: string; paths: string[] }
  /** Nothing was written, because these files are already there. */
  | { type: "export_exists"; clientRef: string; paths: string[] }
  /** A file this client asked to open is in a new tab. Its snapshot arrives just before this. */
  | { type: "opened"; name: string; warnings: string[] }
  | { type: "chat"; event: ChatEvent }
  /** The submission was valid but changed nothing. */
  | { type: "ignored"; clientRef: string }
  | { type: "rejected"; clientRef?: string; code: string; message: string };

function unionRects(a: Rect, b: Rect): Rect {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return {
    x,
    y,
    width: Math.max(a.x + a.width, b.x + b.width) - x,
    height: Math.max(a.y + a.height, b.y + b.height) - y,
  };
}

export function summarizeTransaction(
  transaction: Transaction,
  reverted: boolean,
): TransactionSummary {
  let changedPixels = 0;
  let bounds: Rect | null = null;
  const changes = new Set<Patch["kind"]>();
  for (const patch of transaction.patches) {
    changes.add(patch.kind);
    if (patch.kind !== "pixels") {
      continue;
    }
    for (let offset = 0; offset < patch.before.length; offset++) {
      if (patch.before[offset] !== patch.after[offset]) {
        changedPixels++;
      }
    }
    bounds = bounds ? unionRects(bounds, patch.rect) : patch.rect;
  }
  return {
    id: transaction.id,
    seq: transaction.seq,
    actor: transaction.actor,
    label: transaction.label,
    kind: transaction.kind,
    task: transaction.task,
    revertOf: transaction.revertOf,
    changes: [...changes],
    changedPixels,
    bounds,
    reverted,
  };
}

function toWirePatch(patch: Patch): WirePatch {
  switch (patch.kind) {
    case "pixels":
      return {
        kind: "pixels",
        celKey: patch.celKey,
        rect: patch.rect,
        after: pixelsToBase64(patch.after),
      };
    case "palette":
      return { kind: "palette", after: patch.after };
    case "structure":
      return {
        kind: "structure",
        after: patch.after,
        celsAdded: patch.celsAdded.map((cel) => ({
          key: cel.key,
          pixels: pixelsToBase64(cel.pixels),
          ...(cel.linkedTo ? { linkedTo: cel.linkedTo } : {}),
        })),
        celsRemoved: patch.celsRemoved.map((cel) => cel.key),
      };
  }
}

export function toWirePatches(patches: readonly Patch[]): WirePatch[] {
  return patches.map(toWirePatch);
}

/** Brings a client's copy of the sprite up to date with one committed transaction. */
export function applyWirePatches(
  sprite: Sprite,
  patches: readonly WirePatch[],
): void {
  for (const patch of patches) {
    switch (patch.kind) {
      case "pixels": {
        const cel = sprite.cels.get(patch.celKey as CelKey);
        if (!cel) {
          break;
        }
        markPixelsChanged(cel.pixels);
        const after = base64ToPixels(patch.after, sprite.colorMode);
        const { rect } = patch;
        for (let row = 0; row < rect.height; row++) {
          const start = row * rect.width;
          cel.pixels.set(
            after.subarray(start, start + rect.width),
            (rect.y + row) * sprite.width + rect.x,
          );
        }
        break;
      }
      case "palette":
        sprite.palette.colors = [...patch.after];
        break;
      case "structure":
        for (const key of patch.celsRemoved) {
          sprite.cels.delete(key as CelKey);
        }
        restoreCels(
          sprite.cels,
          patch.celsAdded.map((cel) => ({
            key: cel.key as CelKey,
            pixels: base64ToPixels(
              cel.pixels,
              patch.after.colorMode ?? "indexed",
            ),
            linkedTo: cel.linkedTo as CelKey | undefined,
          })),
        );
        restoreStructure(sprite, patch.after);
        break;
    }
  }
}

/** Adds a committed transaction to a client's history, updating the edits it undoes or redoes. */
export function appendSummary(
  history: readonly TransactionSummary[],
  summary: TransactionSummary,
): TransactionSummary[] {
  const next = history.map((entry) =>
    summary.kind !== "edit" && summary.revertOf?.includes(entry.id)
      ? { ...entry, reverted: summary.kind === "undo" }
      : entry,
  );
  next.push(summary);
  return next;
}
