import type { Sprite } from "@motif/core";

export interface ImportResult {
  sprite: Sprite;
  /** Things that could not be carried over exactly, in plain words for the user. */
  warnings: string[];
}

export interface ImportOptions {
  id: string;
  name: string;
}
