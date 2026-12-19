import type { Sprite } from "@motif/core";

export interface ImportResult {
  sprite: Sprite;
  /** Things that could not be carried over exactly, in plain words for the user. */
  warnings: string[];
  /** Present when the image's pixel grid was restored: what was found. */
  restored?: RestoreReport;
}

/** What restoring a pixel grid found, for the reply to the user or agent. */
export interface RestoreReport {
  /** The image as it was in the file. */
  sourceWidth: number;
  sourceHeight: number;
  /** Screen pixels per art pixel. */
  pixelSize: number;
  /** 0 to 1: how sharply the grid stood out. */
  confidence: number;
  /** The background made transparent, when one was: #rrggbb, or "checkerboard". */
  background?: string;
}

export interface ImportOptions {
  id: string;
  name: string;
}
