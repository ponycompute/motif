import { MotifError } from "../errors";
import type { Layer } from "./sprite";

/** Index of the layer with this id, or -1. */
function indexOf(layers: readonly Layer[], id: string | undefined): number {
  return id === undefined ? -1 : layers.findIndex((layer) => layer.id === id);
}

/** The groups around a layer, innermost first. */
export function ancestorsOf(layers: readonly Layer[], index: number): Layer[] {
  const ancestors: Layer[] = [];
  let parent = indexOf(layers, layers[index]?.parent);
  while (parent > index && ancestors.length < layers.length) {
    ancestors.push(layers[parent]);
    parent = indexOf(layers, layers[parent].parent);
  }
  return ancestors;
}

/** How deep in groups a layer sits: 0 at the top level. */
export function layerDepth(layers: readonly Layer[], index: number): number {
  return ancestorsOf(layers, index).length;
}

export function isInside(
  layers: readonly Layer[],
  index: number,
  groupId: string,
): boolean {
  return ancestorsOf(layers, index).some((group) => group.id === groupId);
}

/**
 * The stack positions a layer covers with everything inside it: `[start, end]`, where `end`
 * is the layer itself and `start` its lowest descendant (or itself).
 */
export function layerBlock(
  layers: readonly Layer[],
  index: number,
): [start: number, end: number] {
  let start = index;
  const id = layers[index].id;
  while (start > 0 && isInside(layers, start - 1, id)) {
    start -= 1;
  }
  return [start, index];
}

/** Whether the layer and every group around it are visible. */
export function isLayerShown(layers: readonly Layer[], index: number): boolean {
  return (
    layers[index].visible &&
    ancestorsOf(layers, index).every((group) => group.visible)
  );
}

/**
 * Checks the stack's groups: every `parent` names a group above the layer, and the layers
 * between a layer and its group all belong to that group, so each group's contents sit in
 * one run right under it.
 */
export function validateLayerTree(
  layers: readonly Layer[],
  opType: string,
): void {
  layers.forEach((layer, index) => {
    if (layer.parent === undefined) {
      return;
    }
    const parent = indexOf(layers, layer.parent);
    if (parent < 0 || !layers[parent].group) {
      throw new MotifError(
        "invalid_argument",
        `${opType}: "${layer.parent}" is not a group, so layer "${layer.id}" cannot be in it.`,
      );
    }
    if (parent < index) {
      throw new MotifError(
        "invalid_argument",
        `${opType}: layer "${layer.id}" must sit below its group "${layer.parent}" in the stack.`,
      );
    }
    for (let between = index + 1; between < parent; between++) {
      if (!isInside(layers, between, layer.parent)) {
        throw new MotifError(
          "invalid_argument",
          `${opType}: a group's layers must sit together right under it, but "${layers[between].id}" is between "${layer.id}" and its group "${layer.parent}".`,
        );
      }
    }
  });
}

/**
 * Where one step up (+1) or down (-1) takes a layer, for the editor's move buttons: past
 * its neighbour, into a group it meets, or out of the group it reaches the edge of. Returns
 * the `move_layer` index and parent, or null at the top or bottom of the stack.
 */
export function layerStep(
  layers: readonly Layer[],
  layerId: string,
  direction: 1 | -1,
): { index: number; parent: string | null } | null {
  const position = indexOf(layers, layerId);
  if (position < 0) {
    return null;
  }
  const [start, end] = layerBlock(layers, position);
  const parent = layers[position].parent ?? null;
  // The stack without the moved block, which sat between rest[start - 1] and rest[start].
  const rest = [...layers.slice(0, start), ...layers.slice(end + 1)];
  if (direction === 1) {
    const above = rest[start];
    if (!above) {
      return null;
    }
    if (above.id === parent) {
      // At the top of its group: out, just above the group.
      return { index: start + 1, parent: above.parent ?? null };
    }
    const sibling = rest[indexOf(rest, siblingOf(rest, start, parent))];
    if (sibling.group) {
      // Into the group above, at the bottom of its contents.
      return { index: start, parent: sibling.id };
    }
    return { index: start + 1, parent };
  }
  const below = rest[start - 1];
  if (!below || (below.parent ?? null) !== parent) {
    if (parent === null) {
      return null;
    }
    // At the bottom of its group: out, just under the group's contents.
    const group = indexOf(rest, parent);
    const [groupStart] = layerBlock(rest, group);
    return { index: groupStart, parent: rest[group].parent ?? null };
  }
  if (below.group) {
    // Into the group below, at the top of its contents.
    return { index: start - 1, parent: below.id };
  }
  return { index: start - 1, parent };
}

/** The ancestor of rest[index] (or itself) whose parent is `parent`. */
function siblingOf(
  layers: readonly Layer[],
  index: number,
  parent: string | null,
): string {
  let current = layers[index];
  while ((current.parent ?? null) !== parent) {
    current = layers[indexOf(layers, current.parent)];
  }
  return current.id;
}
