import type { ColorMode } from "../sprite/color-mode";
import type {
  ExportTarget,
  Frame,
  Layer,
  Slice,
  Sprite,
  Tag,
} from "../sprite/sprite";

/** Everything about a sprite's shape other than pixels and palette. */
export interface Structure {
  name: string;
  width: number;
  height: number;
  /** Absent from structures sent by older servers, which were all indexed. */
  colorMode?: ColorMode;
  layers: Layer[];
  frames: Frame[];
  tags: Tag[];
  /** Absent from structures sent by older servers, which had no slices. */
  slices?: Slice[];
  exportTargets: ExportTarget[];
  nextLayerNumber: number;
  nextFrameNumber: number;
}

export function captureStructure(sprite: Structure): Structure {
  return {
    name: sprite.name,
    width: sprite.width,
    height: sprite.height,
    colorMode: sprite.colorMode ?? "indexed",
    layers: sprite.layers.map((layer) => ({ ...layer })),
    frames: sprite.frames.map((frame) => ({ ...frame })),
    tags: sprite.tags.map((tag) => ({ ...tag })),
    slices: (sprite.slices ?? []).map(copySlice),
    // Older clients and saved documents predate export targets.
    exportTargets: (sprite.exportTargets ?? []).map((target) => ({
      ...target,
    })),
    nextLayerNumber: sprite.nextLayerNumber,
    nextFrameNumber: sprite.nextFrameNumber,
  };
}

export function restoreStructure(sprite: Sprite, structure: Structure): void {
  const copy = captureStructure(structure);
  sprite.name = copy.name;
  sprite.width = copy.width;
  sprite.height = copy.height;
  sprite.colorMode = copy.colorMode ?? "indexed";
  sprite.layers = copy.layers;
  sprite.frames = copy.frames;
  sprite.tags = copy.tags;
  sprite.slices = copy.slices ?? [];
  sprite.exportTargets = copy.exportTargets;
  sprite.nextLayerNumber = copy.nextLayerNumber;
  sprite.nextFrameNumber = copy.nextFrameNumber;
}

export function copySlice(slice: Slice): Slice {
  return {
    ...slice,
    ...(slice.center ? { center: { ...slice.center } } : {}),
    ...(slice.pivot ? { pivot: { ...slice.pivot } } : {}),
  };
}

export function structuresEqual(a: Structure, b: Structure): boolean {
  const key = (structure: Structure): string =>
    JSON.stringify([
      structure.name,
      structure.width,
      structure.height,
      structure.colorMode ?? "indexed",
      structure.layers.map((layer) => [
        layer.id,
        layer.name,
        layer.visible,
        layer.opacity,
        layer.blendMode ?? "normal",
        layer.group ?? false,
        layer.parent ?? null,
        layer.reference ?? false,
      ]),
      structure.frames.map((frame) => [frame.id, frame.durationMs]),
      structure.tags.map((tag) => [
        tag.name,
        tag.fromFrame,
        tag.toFrame,
        tag.direction ?? "forward",
      ]),
      structure.slices ?? [],
      (structure.exportTargets ?? []).map((target) => [
        target.format,
        target.path,
        target.scale,
        target.tag,
        target.frame,
        target.columns,
        target.trim,
        target.padding,
        target.layout,
        target.mergeDuplicates,
        target.splitLayers,
      ]),
      structure.nextLayerNumber,
      structure.nextFrameNumber,
    ]);
  return key(a) === key(b);
}
