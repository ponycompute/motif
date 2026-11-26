import type { Frame, Layer, Sprite, Tag } from "../sprite/sprite";

/** Everything about a sprite's shape other than pixels and palette. */
export interface Structure {
  layers: Layer[];
  frames: Frame[];
  tags: Tag[];
  nextLayerNumber: number;
  nextFrameNumber: number;
}

export function captureStructure(sprite: Sprite): Structure {
  return {
    layers: sprite.layers.map((layer) => ({ ...layer })),
    frames: sprite.frames.map((frame) => ({ ...frame })),
    tags: sprite.tags.map((tag) => ({ ...tag })),
    nextLayerNumber: sprite.nextLayerNumber,
    nextFrameNumber: sprite.nextFrameNumber,
  };
}

export function restoreStructure(sprite: Sprite, structure: Structure): void {
  const copy = captureStructure({ ...sprite, ...structure });
  sprite.layers = copy.layers;
  sprite.frames = copy.frames;
  sprite.tags = copy.tags;
  sprite.nextLayerNumber = copy.nextLayerNumber;
  sprite.nextFrameNumber = copy.nextFrameNumber;
}

export function structuresEqual(a: Structure, b: Structure): boolean {
  const key = (structure: Structure): string =>
    JSON.stringify([
      structure.layers.map((layer) => [
        layer.id,
        layer.name,
        layer.visible,
        layer.opacity,
      ]),
      structure.frames.map((frame) => [frame.id, frame.durationMs]),
      structure.tags.map((tag) => [tag.name, tag.fromFrame, tag.toFrame]),
      structure.nextLayerNumber,
      structure.nextFrameNumber,
    ]);
  return key(a) === key(b);
}
