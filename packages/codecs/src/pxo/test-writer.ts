import { strToU8, type Zippable, zipSync } from "fflate";

// Builds .pxo bytes laid out the way Pixelorama 1.x saves projects, so the importer can be
// tested without Pixelorama installed.

export interface PxoLayerSpec {
  name: string;
  /** 0 pixel, 1 group, 2 3D, 3 tilemap, 4 audio. */
  type?: number;
  visible?: boolean;
  opacity?: number;
  parent?: number;
  blendMode?: number;
  clippingMask?: boolean;
  effects?: { name: string; enabled?: boolean }[];
  opacityKeyframes?: boolean;
}

export interface PxoCelSpec {
  width: number;
  height: number;
  x?: number;
  y?: number;
  /** RGBA bytes, `width * height * 4` long. */
  rgba: number[];
  opacity?: number;
  zIndex?: number;
}

export interface PxoSpec {
  width: number;
  height: number;
  version?: number;
  colorMode?: number;
  fps?: number;
  layers: PxoLayerSpec[];
  /** One cel per layer; undefined for an empty cel. */
  frames: { duration?: number; cels: (PxoCelSpec | undefined)[] }[];
  tags?: { name: string; from: number; to: number }[];
  palette?: { name: string; colors: [number, number, number, number][] };
}

const godotColor = (channels: number[]) =>
  `(${channels.map((channel) => (channel / 255).toFixed(4)).join(", ")})`;

export function writePxo(spec: PxoSpec): Uint8Array {
  const version = spec.version ?? 8;
  const files: Zippable = {};
  const layers = spec.layers.map((layer) => ({
    name: layer.name,
    type: layer.type ?? 0,
    visible: layer.visible ?? true,
    locked: false,
    opacity: layer.opacity ?? 1,
    parent: layer.parent ?? -1,
    blend_mode: layer.blendMode ?? (layer.type === 1 ? -2 : 0),
    clipping_mask: layer.clippingMask ?? false,
    ui_color: "(0.0, 0.0, 0.0, 0.0)",
    effects: (layer.effects ?? []).map((effect) => ({
      name: effect.name,
      enabled: effect.enabled ?? true,
      params: "{}",
    })),
    animated_params: layer.opacityKeyframes
      ? 'Dictionary[String, Dictionary]({\n"opacity": {\n0: {\n"ease": 0,\n"id": 0,\n"trans": 0,\n"value": 1.0\n},\n2: {\n"ease": 0,\n"id": 1,\n"trans": 0,\n"value": 0.2\n}\n}\n})'
      : 'Dictionary[String, Dictionary]({\n"opacity": {}\n})',
    metadata: {},
    ...(layer.type === 1 ? { expanded: true } : { new_cels_linked: false }),
  }));

  const frames = spec.frames.map((frame, frameIndex) => ({
    duration: frame.duration ?? 1,
    metadata: {},
    cels: spec.layers.map((layer, layerIndex) => {
      const cel = frame.cels[layerIndex];
      const json: Record<string, unknown> = {
        opacity: cel?.opacity ?? 1,
        z_index: cel?.zIndex ?? 0,
        ui_color: "(0.0, 0.0, 0.0, 0.0)",
        metadata: {},
      };
      const type = layer.type ?? 0;
      if (type !== 0 && type !== 3) {
        if (version >= 8) {
          json.offset = "(0, 0)";
        }
        return json;
      }
      let width = cel?.width ?? 1;
      let height = cel?.height ?? 1;
      let rgba = Uint8Array.from(cel?.rgba ?? [0, 0, 0, 0]);
      if (version >= 8) {
        json.offset = `(${cel?.x ?? 0}, ${cel?.y ?? 0})`;
        json.image_size = `Vector2i(${width}, ${height})`;
      } else {
        // Older projects stored every cel at canvas size.
        const canvas = new Uint8Array(spec.width * spec.height * 4);
        for (let index = 0; index < width * height; index++) {
          const x = (cel?.x ?? 0) + (index % width);
          const y = (cel?.y ?? 0) + Math.floor(index / width);
          if (x >= 0 && y >= 0 && x < spec.width && y < spec.height) {
            canvas.set(
              rgba.subarray(index * 4, index * 4 + 4),
              (y * spec.width + x) * 4,
            );
          }
        }
        width = spec.width;
        height = spec.height;
        rgba = canvas;
      }
      const path = `image_data/frames/${frameIndex + 1}/`;
      files[`${path}layer_${layerIndex + 1}`] = rgba;
      files[`${path}indices_layer_${layerIndex + 1}`] = new Uint8Array(
        width * height,
      );
      return json;
    }),
  }));

  const palettes = spec.palette
    ? [
        {
          [spec.palette.name]: JSON.stringify({
            comment: "",
            width: 8,
            height: 8,
            colors: spec.palette.colors.map((color, index) => ({
              color: godotColor(color),
              index,
            })),
          }),
        },
      ]
    : [];

  const data = {
    pixelorama_version: "v1.2.3-stable",
    pxo_version: version,
    size_x: spec.width,
    size_y: spec.height,
    color_mode: spec.colorMode ?? 5,
    layers,
    frames,
    tags: (spec.tags ?? []).map((tag) => ({
      ...tag,
      color: "ff0000ff",
    })),
    palettes,
    project_current_palette_name: spec.palette?.name ?? "",
    fps: spec.fps ?? 6,
    brushes: [],
    guides: [],
    tilesets: [],
  };
  files["data.json"] = strToU8(JSON.stringify(data));
  files.mimetype = strToU8("application/x-pixelorama");
  return zipSync(files);
}
