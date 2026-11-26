import type { ImportWarnings } from "./warnings";

/** A layer or group as stored in the source file. */
export interface LayerNode {
  name: string;
  visible: boolean;
  /** 0 to 1. */
  opacity: number;
  /** Index of the enclosing group in the same list, or -1 at the top level. */
  parent: number;
  isGroup: boolean;
  /** For groups: whether the group's opacity fades what is inside it. */
  opacityAffectsChildren: boolean;
}

/** A layer as Motif sees it once the groups around it are removed. */
export interface FlatLayer {
  /** The layer's name, prefixed by its groups' names ("Body/Arm"). */
  name: string;
  visible: boolean;
  opacity: number;
}

function ancestorsOf(nodes: LayerNode[], index: number): LayerNode[] {
  const ancestors: LayerNode[] = [];
  const seen = new Set<number>([index]);
  let parent = nodes[index].parent;
  while (parent >= 0 && parent < nodes.length && !seen.has(parent)) {
    seen.add(parent);
    ancestors.push(nodes[parent]);
    parent = nodes[parent].parent;
  }
  return ancestors;
}

/**
 * Flattens the nodes for which `keep` is true (groups are never kept): a layer inside a hidden
 * group is hidden, and a group's opacity is multiplied into each layer inside it. Returns the
 * flat layers keyed by node index.
 */
export function flattenGroups(
  nodes: LayerNode[],
  keep: (index: number) => boolean,
  warnings: ImportWarnings,
): Map<number, FlatLayer> {
  const flat = new Map<number, FlatLayer>();
  const fadedGroups = new Map<LayerNode, number>();
  nodes.forEach((node, index) => {
    if (node.isGroup || !keep(index)) {
      return;
    }
    const ancestors = ancestorsOf(nodes, index);
    let visible = node.visible;
    let opacity = node.opacity;
    for (const group of ancestors) {
      visible &&= group.visible;
      if (group.opacityAffectsChildren && group.opacity < 1) {
        opacity *= group.opacity;
        fadedGroups.set(group, (fadedGroups.get(group) ?? 0) + 1);
      }
    }
    const path = [...ancestors.reverse().map((group) => group.name), node.name];
    flat.set(index, { name: path.join("/"), visible, opacity });
  });
  for (const [group, layerCount] of fadedGroups) {
    if (layerCount > 1) {
      warnings.add(
        `Group "${group.name}" was at ${Math.round(group.opacity * 100)}% opacity. Motif has no groups, so that opacity was applied to each layer inside it; where those layers overlap, the result can look slightly different.`,
      );
    }
  }
  return flat;
}
