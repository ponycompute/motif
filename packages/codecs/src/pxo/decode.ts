import { MotifError } from "@motif/core";
import { strFromU8, type UnzipFileInfo, unzipSync } from "fflate";
import {
  buildSprite,
  type DraftCel,
  type DraftLayer,
  type DraftTag,
} from "../import/build-sprite";
import { flattenGroups, type LayerNode } from "../import/layer-tree";
import { placeRgba } from "../import/rgba-patch";
import type { ImportOptions, ImportResult } from "../import/types";
import { ImportWarnings } from "../import/warnings";

// Layout of Pixelorama 1.0+ projects (a ZIP holding data.json and raw RGBA8 cel images), as
// written by Project.serialize() and OpenSave.save_pxo_file() in Pixelorama (MIT licence).

const ZIP_SIGNATURE = [0x50, 0x4b, 0x03, 0x04];
const DATA_FILE = "data.json";
const CEL_IMAGE = /^image_data\/frames\/\d+\/layer_\d+$/;
/** Larger entries are skipped rather than inflated; Motif canvases are at most 1024x1024. */
const MAX_ENTRY_BYTES = 64 * 1024 * 1024;

/** Godot's Image.FORMAT_RGBA8. */
const COLOR_MODE_RGBA8 = 5;
const COLOR_MODE_INDEXED = -1;
/** Indexed mode's value in project files up to version 5. */
const LEGACY_INDEXED_MODES = [40, 48];
const DEFAULT_FPS = 6;

const LAYER_PIXEL = 0;
const LAYER_GROUP = 1;
const LAYER_3D = 2;
const LAYER_TILEMAP = 3;
const LAYER_AUDIO = 4;

const BLEND_PASS_THROUGH = -2;
const BLEND_NORMAL = 0;
const BLEND_MODES = [
  "Normal",
  "Erase",
  "Darken",
  "Multiply",
  "Color Burn",
  "Linear Burn",
  "Lighten",
  "Screen",
  "Color Dodge",
  "Add",
  "Overlay",
  "Soft Light",
  "Hard Light",
  "Difference",
  "Exclusion",
  "Subtract",
  "Divide",
  "Hue",
  "Saturation",
  "Color",
  "Luminosity",
  "Intersection",
  "Match Colors",
];

interface PxoLayer {
  type?: unknown;
  name?: unknown;
  visible?: unknown;
  opacity?: unknown;
  parent?: unknown;
  blend_mode?: unknown;
  clipping_mask?: unknown;
  effects?: unknown;
  animated_params?: unknown;
}

interface PxoCel {
  opacity?: unknown;
  z_index?: unknown;
  offset?: unknown;
  image_size?: unknown;
}

interface PxoFrame {
  cels?: unknown;
  duration?: unknown;
}

interface PxoTag {
  name?: unknown;
  from?: unknown;
  to?: unknown;
}

interface PxoProject {
  pxo_version?: unknown;
  size_x?: unknown;
  size_y?: unknown;
  color_mode?: unknown;
  fps?: unknown;
  layers?: unknown;
  frames?: unknown;
  frame_duration?: unknown;
  tags?: unknown;
  palettes?: unknown;
  project_current_palette_name?: unknown;
}

function damaged(): MotifError {
  return new MotifError(
    "invalid_argument",
    "This Pixelorama file is damaged, so it cannot be read.",
  );
}

function asNumber(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function asArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

function asRecord<T>(value: unknown): T {
  return (value !== null && typeof value === "object" ? value : {}) as T;
}

/** Reads Godot's text form of a vector, "(3, 4)" or "Vector2i(3, 4)". */
function parseVector(value: unknown): [number, number] | undefined {
  const match =
    typeof value === "string"
      ? /(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/.exec(value)
      : null;
  return match
    ? [Math.round(Number(match[1])), Math.round(Number(match[2]))]
    : undefined;
}

/** Reads Godot's text form of a colour, "(r, g, b, a)" with 0..1 channels, as hex. */
function parseColor(value: unknown): string | undefined {
  if (typeof value !== "string") {
    return undefined;
  }
  const channels = value.match(/-?\d+(?:\.\d+)?(?:e-?\d+)?/gi)?.map(Number);
  if (!channels || channels.length < 3) {
    return undefined;
  }
  const [r, g, b, a = 1] = channels.map((channel) =>
    Math.min(255, Math.max(0, Math.round(channel * 255))),
  );
  const pair = (channel: number) => channel.toString(16).padStart(2, "0");
  return `#${pair(r)}${pair(g)}${pair(b)}${a === 255 ? "" : pair(a)}`;
}

function unzip(bytes: Uint8Array): Record<string, Uint8Array> {
  if (!ZIP_SIGNATURE.every((byte, index) => bytes[index] === byte)) {
    throw new MotifError(
      "invalid_argument",
      "This .pxo file is in the format of Pixelorama versions before 1.0, which Motif cannot read. Open it in Pixelorama 1.0 or newer, save it, and import it again.",
    );
  }
  try {
    return unzipSync(bytes, {
      filter: (entry: UnzipFileInfo) =>
        entry.originalSize <= MAX_ENTRY_BYTES &&
        (entry.name === DATA_FILE || CEL_IMAGE.test(entry.name)),
    });
  } catch {
    throw damaged();
  }
}

function readProject(files: Record<string, Uint8Array>): PxoProject {
  const data = files[DATA_FILE];
  if (!data) {
    throw damaged();
  }
  try {
    return asRecord<PxoProject>(JSON.parse(strFromU8(data)));
  } catch {
    throw damaged();
  }
}

function blendModeName(mode: number, version: number): string {
  // Erase was inserted after Normal in project version 4.
  const index = version < 4 && mode >= 1 ? mode + 1 : mode;
  return BLEND_MODES[index] ?? `number ${mode}`;
}

function warnLayerFeatures(
  layer: PxoLayer,
  name: string,
  isGroup: boolean,
  version: number,
  warnings: ImportWarnings,
): void {
  const kind = isGroup ? "Group" : "Layer";
  const blendMode = asNumber(layer.blend_mode, BLEND_NORMAL);
  if (
    blendMode !== BLEND_NORMAL &&
    !(isGroup && blendMode === BLEND_PASS_THROUGH)
  ) {
    warnings.add(
      `${kind} "${name}" uses the ${blendModeName(blendMode, version)} blend mode; Motif only blends normally, so it was imported with normal blending.`,
    );
  }
  if (layer.clipping_mask === true) {
    warnings.add(
      `${kind} "${name}" is a clipping mask in Pixelorama; Motif has no clipping masks, so it was imported as an ordinary layer.`,
    );
  }
  const effects = asArray<{ name?: unknown; enabled?: unknown }>(
    layer.effects,
  ).filter(
    (effect) => asRecord<{ enabled?: unknown }>(effect).enabled !== false,
  );
  if (effects.length > 0) {
    const names = effects
      .map((effect) => asRecord<{ name?: unknown }>(effect).name)
      .filter((effectName) => typeof effectName === "string");
    warnings.add(
      `${kind} "${name}" has layer effects${names.length > 0 ? ` (${names.join(", ")})` : ""}; Motif has no layer effects, so it was imported without them.`,
    );
  }
  if (
    typeof layer.animated_params === "string" &&
    /"opacity":\s*\{\s*-?\d+\s*:/.test(layer.animated_params)
  ) {
    warnings.add(
      `${kind} "${name}" changes opacity over time; Motif layer opacity does not animate, so it was imported at its base opacity.`,
    );
  }
}

function paletteSeed(project: PxoProject): string[] {
  const name = project.project_current_palette_name;
  if (typeof name !== "string" || name === "") {
    return [];
  }
  for (const entry of asArray<Record<string, unknown>>(project.palettes)) {
    const serialized = asRecord<Record<string, unknown>>(entry)[name];
    if (typeof serialized !== "string") {
      continue;
    }
    try {
      const palette = asRecord<{ colors?: unknown }>(JSON.parse(serialized));
      return asArray<{ color?: unknown; index?: unknown }>(palette.colors)
        .map((swatch) => asRecord<{ color?: unknown; index?: unknown }>(swatch))
        .map((swatch) => ({
          color: parseColor(swatch.color),
          index: asNumber(swatch.index, 0),
        }))
        .sort((left, right) => left.index - right.index)
        .flatMap(({ color }) => (color ? [color] : []));
    } catch {
      return [];
    }
  }
  return [];
}

/** Reads a Pixelorama (.pxo) project, version 1.0 or newer, into a Motif sprite. */
export function decodePxo(
  bytes: Uint8Array,
  options: ImportOptions,
): ImportResult {
  const warnings = new ImportWarnings();
  const files = unzip(bytes);
  const project = readProject(files);
  const version = asNumber(project.pxo_version, 1);
  const width = asNumber(project.size_x, 0);
  const height = asNumber(project.size_y, 0);

  let colorMode = asNumber(project.color_mode, COLOR_MODE_RGBA8);
  if (version <= 5 && LEGACY_INDEXED_MODES.includes(colorMode)) {
    colorMode = COLOR_MODE_INDEXED;
  }
  if (colorMode !== COLOR_MODE_RGBA8 && colorMode !== COLOR_MODE_INDEXED) {
    throw new MotifError(
      "invalid_argument",
      `This Pixelorama file stores its pixels in a format Motif cannot read (Godot image format ${colorMode}). Switch the project to RGBA or indexed colour in Pixelorama, save it, and import it again.`,
    );
  }

  const pxoLayers = asArray<unknown>(project.layers).map((layer) =>
    asRecord<PxoLayer>(layer),
  );
  const pxoFrames = asArray<unknown>(project.frames).map((frame) =>
    asRecord<PxoFrame>(frame),
  );
  const nodes: LayerNode[] = pxoLayers.map((layer, index) => {
    const type = asNumber(layer.type, LAYER_PIXEL);
    return {
      name: typeof layer.name === "string" ? layer.name : `Layer ${index + 1}`,
      visible: layer.visible !== false,
      opacity: Math.min(1, Math.max(0, asNumber(layer.opacity, 1))),
      parent: asNumber(layer.parent, -1),
      isGroup: type === LAYER_GROUP,
      // A pass-through group only gathers layers; Pixelorama ignores its opacity.
      opacityAffectsChildren:
        asNumber(layer.blend_mode, BLEND_NORMAL) !== BLEND_PASS_THROUGH,
    };
  });

  const flat = flattenGroups(
    nodes,
    (index) => {
      const { name } = nodes[index];
      const type = asNumber(pxoLayers[index].type, LAYER_PIXEL);
      if (type === LAYER_3D) {
        warnings.add(
          `3D layer "${name}" was left out; Motif has no 3D layers.`,
        );
        return false;
      }
      if (type === LAYER_AUDIO) {
        warnings.add(
          `Audio layer "${name}" was left out; Motif sprites have no sound.`,
        );
        return false;
      }
      if (type !== LAYER_PIXEL && type !== LAYER_TILEMAP) {
        warnings.add(
          `Layer "${name}" is of a kind Motif does not know and was left out.`,
        );
        return false;
      }
      warnLayerFeatures(pxoLayers[index], name, false, version, warnings);
      return true;
    },
    warnings,
  );
  nodes.forEach((node, index) => {
    if (node.isGroup) {
      warnLayerFeatures(pxoLayers[index], node.name, true, version, warnings);
    }
  });

  const layers: DraftLayer[] = [...flat].map(([layerIndex, layer]) => {
    let reordered = false;
    const cels = pxoFrames.map((frame, frameIndex): DraftCel | undefined => {
      const cel = asArray<unknown>(frame.cels)[layerIndex];
      if (cel === undefined) {
        return undefined;
      }
      const { opacity, z_index, offset, image_size } = asRecord<PxoCel>(cel);
      reordered ||= asNumber(z_index, 0) !== 0;
      // Before project version 8 every cel image covered the whole canvas.
      const [celWidth, celHeight] = parseVector(image_size) ?? [width, height];
      const [x, y] = parseVector(offset) ?? [0, 0];
      const rgba =
        files[`image_data/frames/${frameIndex + 1}/layer_${layerIndex + 1}`];
      if (!rgba || rgba.length !== celWidth * celHeight * 4) {
        warnings.add(
          `The cel on layer "${layer.name}", frame ${frameIndex + 1} is missing or damaged and was imported empty.`,
        );
        return undefined;
      }
      const patch = placeRgba(rgba, x, y, celWidth, celHeight, width, height);
      return patch && { patch, opacity: asNumber(opacity, 1) };
    });
    if (reordered) {
      warnings.add(
        `Layer "${layer.name}" has cels that move above or below other layers on some frames (z-index). Motif keeps each layer at one depth, so they were imported in the layer's usual place.`,
      );
    }
    return { ...layer, cels };
  });

  const fps =
    asNumber(project.fps, DEFAULT_FPS) > 0
      ? asNumber(project.fps, DEFAULT_FPS)
      : DEFAULT_FPS;
  const legacyDurations = asArray<unknown>(project.frame_duration);
  const frameDurationsMs = pxoFrames.map((frame, index) => {
    const multiplier = asNumber(
      frame.duration,
      asNumber(legacyDurations[index], 1),
    );
    return (multiplier * 1000) / fps;
  });

  const tags: DraftTag[] = asArray<unknown>(project.tags).map((tag) => {
    const { name, from, to } = asRecord<PxoTag>(tag);
    // Pixelorama numbers frames from 1.
    return {
      name: typeof name === "string" ? name : "",
      from: asNumber(from, 1) - 1,
      to: asNumber(to, 1) - 1,
    };
  });

  return buildSprite(
    {
      format: "Pixelorama",
      width,
      height,
      layers,
      frameDurationsMs,
      tags,
      paletteSeed: colorMode === COLOR_MODE_INDEXED ? paletteSeed(project) : [],
    },
    options,
    warnings,
  );
}
