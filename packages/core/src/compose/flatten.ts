import { MotifError } from "../errors";
import { parseHexColor } from "../palette/color";
import { celKey, type Sprite } from "../sprite/sprite";

/**
 * Composites the visible layers of one frame, bottom first, into straight-alpha RGBA
 * (4 bytes per pixel). The editor canvas and agent screenshots both render from this.
 */
export function flattenFrame(
  sprite: Sprite,
  frameId: string,
): Uint8ClampedArray {
  if (!sprite.frames.some((frame) => frame.id === frameId)) {
    throw new MotifError("frame_not_found", `No frame "${frameId}".`);
  }
  const lookup = sprite.palette.colors.map(parseHexColor);
  const pixelCount = sprite.width * sprite.height;
  const output = new Uint8ClampedArray(pixelCount * 4);
  for (const layer of sprite.layers) {
    const cel = sprite.cels.get(celKey({ layer: layer.id, frame: frameId }));
    if (!layer.visible || layer.opacity <= 0 || !cel) {
      continue;
    }
    for (let index = 0; index < pixelCount; index++) {
      const color = lookup[cel.pixels[index]];
      const sourceAlpha = (color.a / 255) * layer.opacity;
      if (sourceAlpha <= 0) {
        continue;
      }
      const offset = index * 4;
      const destinationAlpha = output[offset + 3] / 255;
      const alpha = sourceAlpha + destinationAlpha * (1 - sourceAlpha);
      const blend = (source: number, destination: number): number =>
        (source * sourceAlpha +
          destination * destinationAlpha * (1 - sourceAlpha)) /
        alpha;
      output[offset] = blend(color.r, output[offset]);
      output[offset + 1] = blend(color.g, output[offset + 1]);
      output[offset + 2] = blend(color.b, output[offset + 2]);
      output[offset + 3] = alpha * 255;
    }
  }
  return output;
}
