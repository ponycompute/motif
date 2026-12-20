import { MotifError } from "../errors";
import { validateExportTarget } from "../export/export-target";
import { normalizeHexColor } from "../palette/color";
import { linkedKeys, linkTarget } from "../sprite/cel-links";
import { COLOR_MODES, convertPixels } from "../sprite/color-mode";
import { layerBlock, validateLayerTree } from "../sprite/layer-tree";
import {
  anchorOffset,
  requireCanvasSize,
  resizePixels,
} from "../sprite/resize";
import {
  BLEND_MODES,
  blankCelPixels,
  type Cel,
  type CelKey,
  celKey,
  DEFAULT_FRAME_DURATION_MS,
  MAX_SPRITE_SIZE,
  type Slice,
  type Sprite,
  TAG_DIRECTIONS,
  type Tag,
} from "../sprite/sprite";
import { captureStructure, structuresEqual } from "../structure/structure";
import type { CelSnapshot, StructureOp, StructurePatch } from "./op";

export const MAX_LAYERS = 64;
export const MAX_FRAMES = 256;

function requireLayerIndex(
  sprite: Sprite,
  opType: string,
  layerId: string,
): number {
  const index = sprite.layers.findIndex((layer) => layer.id === layerId);
  if (index < 0) {
    throw new MotifError(
      "layer_not_found",
      `${opType}: no layer "${layerId}". Layers: ${sprite.layers.map((layer) => layer.id).join(", ")}.`,
    );
  }
  return index;
}

function requireFrameIndex(
  sprite: Sprite,
  opType: string,
  frameId: string,
): number {
  const index = sprite.frames.findIndex((frame) => frame.id === frameId);
  if (index < 0) {
    throw new MotifError(
      "frame_not_found",
      `${opType}: no frame "${frameId}". Frames: ${sprite.frames.map((frame) => frame.id).join(", ")}.`,
    );
  }
  return index;
}

function requirePosition(
  opType: string,
  index: number | undefined,
  max: number,
): number {
  if (index === undefined) {
    return max;
  }
  if (!Number.isInteger(index) || index < 0 || index > max) {
    throw new MotifError(
      "invalid_argument",
      `${opType}: index must be an integer from 0 to ${max}; got ${index}.`,
    );
  }
  return index;
}

function requireDuration(opType: string, durationMs: number): void {
  if (!Number.isInteger(durationMs) || durationMs < 1 || durationMs > 60_000) {
    throw new MotifError(
      "invalid_argument",
      `${opType}: durationMs must be an integer from 1 to 60000; got ${durationMs}.`,
    );
  }
}

/** Each case validates everything before it changes anything. */
function mutate(sprite: Sprite, op: StructureOp): void {
  const blank = (): Cel => ({
    pixels: blankCelPixels(sprite),
  });
  switch (op.type) {
    case "add_layer": {
      if (sprite.layers.length >= MAX_LAYERS) {
        throw new MotifError(
          "invalid_argument",
          `add_layer: a sprite holds at most ${MAX_LAYERS} layers.`,
        );
      }
      const parentIndex =
        op.parent === undefined
          ? -1
          : requireLayerIndex(sprite, op.type, op.parent);
      const index = requirePosition(
        op.type,
        op.index ?? (parentIndex >= 0 ? parentIndex : undefined),
        sprite.layers.length,
      );
      const id = `L${sprite.nextLayerNumber}`;
      const layers = sprite.layers.slice();
      layers.splice(index, 0, {
        id,
        name:
          op.name ??
          `${op.group ? "Group" : "Layer"} ${sprite.nextLayerNumber}`,
        visible: true,
        opacity: 1,
        ...(op.group ? { group: true } : {}),
        ...(op.parent !== undefined ? { parent: op.parent } : {}),
        ...(op.reference && !op.group ? { reference: true } : {}),
      });
      validateLayerTree(layers, op.type);
      sprite.layers = layers;
      sprite.nextLayerNumber += 1;
      if (!op.group) {
        for (const frame of sprite.frames) {
          sprite.cels.set(celKey({ layer: id, frame: frame.id }), blank());
        }
      }
      return;
    }
    case "remove_layer": {
      // A group goes with everything in it.
      const [start, end] = layerBlock(
        sprite.layers,
        requireLayerIndex(sprite, op.type, op.layer),
      );
      const removed = sprite.layers.slice(start, end + 1);
      const kept = [
        ...sprite.layers.slice(0, start),
        ...sprite.layers.slice(end + 1),
      ];
      if (!kept.some((layer) => !layer.group)) {
        throw new MotifError(
          "invalid_argument",
          "remove_layer: a sprite must keep at least one layer that is not a group.",
        );
      }
      sprite.layers = kept;
      for (const layer of removed) {
        for (const frame of sprite.frames) {
          sprite.cels.delete(celKey({ layer: layer.id, frame: frame.id }));
        }
      }
      return;
    }
    case "update_layer": {
      const layer = sprite.layers[requireLayerIndex(sprite, op.type, op.layer)];
      if (op.opacity !== undefined && !(op.opacity >= 0 && op.opacity <= 1)) {
        throw new MotifError(
          "invalid_argument",
          `update_layer: opacity must be from 0 to 1; got ${op.opacity}.`,
        );
      }
      if (op.blendMode !== undefined && !BLEND_MODES.includes(op.blendMode)) {
        throw new MotifError(
          "invalid_argument",
          `update_layer: blendMode must be one of ${BLEND_MODES.join(", ")}; got ${JSON.stringify(op.blendMode)}.`,
        );
      }
      if (op.reference && layer.group) {
        throw new MotifError(
          "invalid_argument",
          "update_layer: a group cannot be a reference layer.",
        );
      }
      layer.name = op.name ?? layer.name;
      layer.visible = op.visible ?? layer.visible;
      if (op.reference === false) {
        delete layer.reference;
      } else if (op.reference) {
        layer.reference = true;
      }
      layer.opacity = op.opacity ?? layer.opacity;
      if (op.blendMode === "normal") {
        delete layer.blendMode;
      } else if (op.blendMode !== undefined) {
        layer.blendMode = op.blendMode;
      }
      return;
    }
    case "move_layer": {
      const from = requireLayerIndex(sprite, op.type, op.layer);
      const [start, end] = layerBlock(sprite.layers, from);
      const block = sprite.layers.slice(start, end + 1);
      const rest = [
        ...sprite.layers.slice(0, start),
        ...sprite.layers.slice(end + 1),
      ];
      const to = requirePosition(op.type, op.index, rest.length);
      if (op.parent && block.some((layer) => layer.id === op.parent)) {
        throw new MotifError(
          "invalid_argument",
          `move_layer: a group cannot go inside itself.`,
        );
      }
      const moved = { ...sprite.layers[from] };
      if (op.parent === null) {
        delete moved.parent;
      } else if (op.parent !== undefined) {
        moved.parent = op.parent;
      }
      block[block.length - 1] = moved;
      const layers = [...rest.slice(0, to), ...block, ...rest.slice(to)];
      validateLayerTree(layers, op.type);
      sprite.layers = layers;
      return;
    }
    case "add_frame": {
      if (sprite.frames.length >= MAX_FRAMES) {
        throw new MotifError(
          "invalid_argument",
          `add_frame: a sprite holds at most ${MAX_FRAMES} frames.`,
        );
      }
      const index = requirePosition(op.type, op.index, sprite.frames.length);
      const source =
        op.copyOf === undefined
          ? undefined
          : sprite.frames[requireFrameIndex(sprite, op.type, op.copyOf)];
      const durationMs =
        op.durationMs ?? source?.durationMs ?? DEFAULT_FRAME_DURATION_MS;
      requireDuration(op.type, durationMs);
      const id = `F${sprite.nextFrameNumber}`;
      sprite.frames.splice(index, 0, { id, durationMs });
      sprite.nextFrameNumber += 1;
      for (const layer of sprite.layers) {
        if (layer.group) {
          continue;
        }
        const copied =
          source &&
          sprite.cels.get(celKey({ layer: layer.id, frame: source.id }));
        sprite.cels.set(
          celKey({ layer: layer.id, frame: id }),
          copied
            ? op.linked
              ? copied
              : { pixels: copied.pixels.slice() }
            : blank(),
        );
      }
      return;
    }
    case "remove_frame": {
      const index = requireFrameIndex(sprite, op.type, op.frame);
      if (sprite.frames.length === 1) {
        throw new MotifError(
          "invalid_argument",
          "remove_frame: a sprite must keep at least one frame.",
        );
      }
      // Tags that start or end on the frame shrink by one; a tag of only that frame goes away.
      const previous = sprite.frames[index - 1]?.id;
      const next = sprite.frames[index + 1]?.id;
      sprite.tags = sprite.tags.flatMap((tag) => {
        if (tag.fromFrame === op.frame && tag.toFrame === op.frame) {
          return [];
        }
        return [
          {
            ...tag,
            fromFrame:
              tag.fromFrame === op.frame && next ? next : tag.fromFrame,
            toFrame:
              tag.toFrame === op.frame && previous ? previous : tag.toFrame,
          },
        ];
      });
      sprite.frames.splice(index, 1);
      for (const layer of sprite.layers) {
        sprite.cels.delete(celKey({ layer: layer.id, frame: op.frame }));
      }
      return;
    }
    case "update_frame": {
      const frame = sprite.frames[requireFrameIndex(sprite, op.type, op.frame)];
      requireDuration(op.type, op.durationMs);
      frame.durationMs = op.durationMs;
      return;
    }
    case "link_cels": {
      if (sprite.layers[requireLayerIndex(sprite, op.type, op.layer)].group) {
        throw new MotifError(
          "invalid_argument",
          `link_cels: "${op.layer}" is a group, which has no cels.`,
        );
      }
      if (
        op.frames.length < 2 ||
        new Set(op.frames).size !== op.frames.length
      ) {
        throw new MotifError(
          "invalid_argument",
          "link_cels: give at least two different frames.",
        );
      }
      for (const frame of op.frames) {
        requireFrameIndex(sprite, op.type, frame);
      }
      const source = sprite.cels.get(
        celKey({ layer: op.layer, frame: op.frames[0] }),
      );
      if (!source) {
        throw new MotifError(
          "cel_not_found",
          `link_cels: layer "${op.layer}" has no cel on frame "${op.frames[0]}".`,
        );
      }
      for (const frame of op.frames.slice(1)) {
        sprite.cels.set(celKey({ layer: op.layer, frame }), source);
      }
      return;
    }
    case "unlink_cel": {
      requireLayerIndex(sprite, op.type, op.layer);
      requireFrameIndex(sprite, op.type, op.frame);
      const key = celKey({ layer: op.layer, frame: op.frame });
      const cel = sprite.cels.get(key);
      if (cel && linkedKeys(sprite.cels, key).length > 0) {
        sprite.cels.set(key, { pixels: cel.pixels.slice() });
      }
      return;
    }
    case "move_frame": {
      const from = requireFrameIndex(sprite, op.type, op.frame);
      const to = requirePosition(op.type, op.index, sprite.frames.length - 1);
      if (from === to) {
        return;
      }
      const positions = sprite.tags.map((tag) => ({
        from: sprite.frames.findIndex((frame) => frame.id === tag.fromFrame),
        to: sprite.frames.findIndex((frame) => frame.id === tag.toFrame),
      }));
      const [moved] = sprite.frames.splice(from, 1);
      sprite.frames.splice(to, 0, moved);
      sprite.tags = sprite.tags.map((tag, index) => ({
        ...tag,
        fromFrame: sprite.frames[positions[index].from]?.id ?? tag.fromFrame,
        toFrame: sprite.frames[positions[index].to]?.id ?? tag.toFrame,
      }));
      return;
    }
    case "set_tag": {
      const from = requireFrameIndex(sprite, op.type, op.fromFrame);
      const to = requireFrameIndex(sprite, op.type, op.toFrame);
      if (op.name.trim() === "") {
        throw new MotifError(
          "invalid_argument",
          "set_tag: the tag needs a name.",
        );
      }
      if (from > to) {
        throw new MotifError(
          "invalid_argument",
          `set_tag: fromFrame "${op.fromFrame}" comes after toFrame "${op.toFrame}".`,
        );
      }
      if (
        op.direction !== undefined &&
        !TAG_DIRECTIONS.includes(op.direction)
      ) {
        throw new MotifError(
          "invalid_argument",
          `set_tag: direction must be one of ${TAG_DIRECTIONS.join(", ")}.`,
        );
      }
      const existing = sprite.tags.findIndex(
        (candidate) => candidate.name === op.name,
      );
      const direction =
        op.direction ?? sprite.tags[existing]?.direction ?? "forward";
      const tag: Tag = {
        name: op.name,
        fromFrame: op.fromFrame,
        toFrame: op.toFrame,
        ...(direction === "forward" ? {} : { direction }),
      };
      if (existing >= 0) {
        sprite.tags[existing] = tag;
      } else {
        sprite.tags.push(tag);
      }
      return;
    }
    case "remove_tag": {
      if (!sprite.tags.some((tag) => tag.name === op.name)) {
        throw new MotifError(
          "invalid_argument",
          `remove_tag: no tag "${op.name}". Tags: ${sprite.tags.map((tag) => tag.name).join(", ") || "none"}.`,
        );
      }
      sprite.tags = sprite.tags.filter((tag) => tag.name !== op.name);
      return;
    }
    case "set_slice": {
      const index = sprite.slices.findIndex((slice) => slice.name === op.name);
      const existing = sprite.slices[index];
      const name = (op.rename ?? op.name).trim();
      if (name === "" || name.length > 80) {
        throw new MotifError(
          "invalid_argument",
          "set_slice: the name must be 1 to 80 characters.",
        );
      }
      if (
        name !== op.name &&
        sprite.slices.some((slice) => slice.name === name)
      ) {
        throw new MotifError(
          "invalid_argument",
          `set_slice: there is already a slice "${name}".`,
        );
      }
      const x = op.x ?? existing?.x;
      const y = op.y ?? existing?.y;
      const width = op.width ?? existing?.width;
      const height = op.height ?? existing?.height;
      if (
        x === undefined ||
        y === undefined ||
        width === undefined ||
        height === undefined
      ) {
        throw new MotifError(
          "invalid_argument",
          `set_slice: a new slice needs x, y, width and height.`,
        );
      }
      const whole = (value: number) => Number.isInteger(value);
      if (
        ![x, y, width, height].every(whole) ||
        width < 1 ||
        height < 1 ||
        Math.abs(x) > MAX_SPRITE_SIZE * 2 ||
        Math.abs(y) > MAX_SPRITE_SIZE * 2 ||
        width > MAX_SPRITE_SIZE * 2 ||
        height > MAX_SPRITE_SIZE * 2
      ) {
        throw new MotifError(
          "invalid_argument",
          "set_slice: x and y must be whole numbers, and width and height whole numbers of at least 1.",
        );
      }
      const center =
        op.center === null ? undefined : (op.center ?? existing?.center);
      if (
        center &&
        (![center.x, center.y, center.width, center.height].every(whole) ||
          center.x < 0 ||
          center.y < 0 ||
          center.width < 1 ||
          center.height < 1 ||
          center.x + center.width > width ||
          center.y + center.height > height)
      ) {
        throw new MotifError(
          "invalid_argument",
          `set_slice: the nine-slice center must lie inside the ${width}x${height} slice, relative to its top-left.`,
        );
      }
      const pivot =
        op.pivot === null ? undefined : (op.pivot ?? existing?.pivot);
      if (pivot && ![pivot.x, pivot.y].every(whole)) {
        throw new MotifError(
          "invalid_argument",
          "set_slice: the pivot must be whole numbers.",
        );
      }
      const color =
        op.color !== undefined
          ? normalizeHexColor(op.color).slice(0, 7)
          : existing?.color;
      const slice: Slice = {
        name,
        x,
        y,
        width,
        height,
        ...(center ? { center: { ...center } } : {}),
        ...(pivot ? { pivot: { ...pivot } } : {}),
        ...(color ? { color } : {}),
      };
      const slices = sprite.slices.slice();
      if (index >= 0) {
        slices[index] = slice;
      } else {
        slices.push(slice);
      }
      sprite.slices = slices;
      return;
    }
    case "remove_slice": {
      if (!sprite.slices.some((slice) => slice.name === op.name)) {
        throw new MotifError(
          "invalid_argument",
          `remove_slice: no slice "${op.name}". Slices: ${sprite.slices.map((slice) => slice.name).join(", ") || "none"}.`,
        );
      }
      sprite.slices = sprite.slices.filter((slice) => slice.name !== op.name);
      return;
    }
    case "set_sprite_name": {
      const name = op.name.trim();
      if (name === "" || name.length > 80) {
        throw new MotifError(
          "invalid_argument",
          "set_sprite_name: the name must be 1 to 80 characters.",
        );
      }
      sprite.name = name;
      return;
    }
    case "set_color_mode": {
      if (!COLOR_MODES.includes(op.mode)) {
        throw new MotifError(
          "invalid_argument",
          `set_color_mode: mode must be one of ${COLOR_MODES.join(", ")}; got ${JSON.stringify(op.mode)}.`,
        );
      }
      if (op.mode === sprite.colorMode) {
        return;
      }
      // Each cel object converts once, so linked cels stay linked.
      const converted = new Map<Cel, Cel>();
      for (const [key, cel] of sprite.cels) {
        let next = converted.get(cel);
        if (!next) {
          next = {
            pixels: convertPixels(
              cel.pixels,
              sprite.colorMode,
              op.mode,
              sprite.palette.colors,
            ),
          };
          converted.set(cel, next);
        }
        sprite.cels.set(key, next);
      }
      sprite.colorMode = op.mode;
      return;
    }
    case "resize_canvas": {
      const to = { width: op.width, height: op.height };
      requireCanvasSize(op.type, to);
      const from = { width: sprite.width, height: sprite.height };
      if (to.width === from.width && to.height === from.height) {
        return;
      }
      const offset = anchorOffset(op.anchor ?? "center", from, to);
      // New cel objects, so the patch records the old pixels and the new ones. Linked cels
      // stay linked: each old cel becomes one new cel.
      const resized = new Map<Cel, Cel>();
      for (const [key, cel] of sprite.cels) {
        let next = resized.get(cel);
        if (!next) {
          next = { pixels: resizePixels(cel.pixels, from, to, offset) };
          resized.set(cel, next);
        }
        sprite.cels.set(key, next);
      }
      sprite.width = to.width;
      sprite.height = to.height;
      // Slices stay over the same part of the drawing.
      sprite.slices = sprite.slices.map((slice) => ({
        ...slice,
        x: slice.x + offset.x,
        y: slice.y + offset.y,
      }));
      return;
    }
    case "set_export_target": {
      const target = validateExportTarget(sprite, op.target);
      const existing = sprite.exportTargets.findIndex(
        (candidate) => candidate.path === target.path,
      );
      if (existing >= 0) {
        sprite.exportTargets[existing] = target;
      } else {
        sprite.exportTargets.push(target);
      }
      return;
    }
    case "remove_export_target": {
      const before = sprite.exportTargets.length;
      sprite.exportTargets = sprite.exportTargets.filter(
        (target) => target.path !== op.path,
      );
      if (sprite.exportTargets.length === before) {
        throw new MotifError(
          "invalid_argument",
          `remove_export_target: no export target at "${op.path}". Targets: ${sprite.exportTargets.map((target) => target.path).join(", ") || "none"}.`,
        );
      }
      return;
    }
    default: {
      const unknown: never = op;
      throw new MotifError(
        "invalid_argument",
        `Unknown op type: ${JSON.stringify((unknown as { type?: unknown }).type)}.`,
      );
    }
  }
}

/** The link a snapshot records, pointing where possible at a cel the other side also has. */
function linkField(
  cels: ReadonlyMap<CelKey, Cel>,
  key: CelKey,
  other: ReadonlyMap<CelKey, Cel>,
): { linkedTo?: CelKey } {
  const cel = cels.get(key);
  const linkedTo = linkTarget(
    cels,
    key,
    (partner) => other.get(partner) === cel,
  );
  return linkedTo ? { linkedTo } : {};
}

export function applyStructureOp(
  sprite: Sprite,
  op: StructureOp,
): StructurePatch | null {
  const before = captureStructure(sprite);
  const celsBefore = new Map<CelKey, Cel>(sprite.cels);
  mutate(sprite, op);
  const after = captureStructure(sprite);

  // A cel replaced by a new object (as a resize does) counts as removed and added.
  const celsAdded: CelSnapshot[] = [];
  for (const [key, cel] of sprite.cels) {
    if (celsBefore.get(key) !== cel) {
      celsAdded.push({
        key,
        pixels: cel.pixels.slice(),
        ...linkField(sprite.cels, key, celsBefore),
      });
    }
  }
  const celsRemoved: CelSnapshot[] = [];
  for (const [key, cel] of celsBefore) {
    if (sprite.cels.get(key) !== cel) {
      celsRemoved.push({
        key,
        pixels: cel.pixels,
        ...linkField(celsBefore, key, sprite.cels),
      });
    }
  }
  if (
    structuresEqual(before, after) &&
    celsAdded.length === 0 &&
    celsRemoved.length === 0
  ) {
    return null;
  }
  return { kind: "structure", before, after, celsAdded, celsRemoved };
}
