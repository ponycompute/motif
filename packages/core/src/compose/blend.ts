import type { BlendMode } from "../sprite/sprite";

type Rgb = [number, number, number];

function separable(mode: BlendMode, b: number, s: number): number {
  switch (mode) {
    case "multiply":
      return b * s;
    case "screen":
      return b + s - b * s;
    case "overlay":
      return hardLight(s, b);
    case "darken":
      return Math.min(b, s);
    case "lighten":
      return Math.max(b, s);
    case "color_dodge":
      return b === 0 ? 0 : s >= 1 ? 1 : Math.min(1, b / (1 - s));
    case "color_burn":
      return b >= 1 ? 1 : s === 0 ? 0 : 1 - Math.min(1, (1 - b) / s);
    case "hard_light":
      return hardLight(b, s);
    case "soft_light": {
      if (s <= 0.5) {
        return b - (1 - 2 * s) * b * (1 - b);
      }
      const d = b <= 0.25 ? ((16 * b - 12) * b + 4) * b : Math.sqrt(b);
      return b + (2 * s - 1) * (d - b);
    }
    case "difference":
      return Math.abs(b - s);
    case "exclusion":
      return b + s - 2 * b * s;
    case "addition":
      return Math.min(1, b + s);
    case "subtract":
      return Math.max(0, b - s);
    case "divide":
      return s === 0 ? (b === 0 ? 0 : 1) : Math.min(1, b / s);
    default:
      return s;
  }
}

function hardLight(b: number, s: number): number {
  return s <= 0.5 ? b * 2 * s : b + (2 * s - 1) - b * (2 * s - 1);
}

const lum = ([r, g, b]: Rgb): number => 0.3 * r + 0.59 * g + 0.11 * b;

function clipColor(color: Rgb): Rgb {
  const l = lum(color);
  const n = Math.min(...color);
  const x = Math.max(...color);
  return color.map((c) => {
    let out = c;
    if (n < 0) {
      out = l + ((out - l) * l) / (l - n);
    }
    if (x > 1) {
      out = l + ((out - l) * (1 - l)) / (x - l);
    }
    return out;
  }) as Rgb;
}

function setLum(color: Rgb, l: number): Rgb {
  const d = l - lum(color);
  return clipColor([color[0] + d, color[1] + d, color[2] + d]);
}

const sat = (color: Rgb): number => Math.max(...color) - Math.min(...color);

function setSat(color: Rgb, s: number): Rgb {
  const max = Math.max(...color);
  const min = Math.min(...color);
  if (max === min) {
    return [0, 0, 0];
  }
  return color.map((c) => ((c - min) * s) / (max - min)) as Rgb;
}

/** The blended colour B(backdrop, source) of a blend mode, channels 0 to 1. */
export function blendColor(mode: BlendMode, backdrop: Rgb, source: Rgb): Rgb {
  switch (mode) {
    case "hue":
      return setLum(setSat(source, sat(backdrop)), lum(backdrop));
    case "saturation":
      return setLum(setSat(backdrop, sat(source)), lum(backdrop));
    case "color":
      return setLum(source, lum(backdrop));
    case "luminosity":
      return setLum(backdrop, lum(source));
    default:
      return [
        separable(mode, backdrop[0], source[0]),
        separable(mode, backdrop[1], source[1]),
        separable(mode, backdrop[2], source[2]),
      ];
  }
}

/**
 * Lays one straight-alpha RGBA image over another in place, scaled by `opacity`, mixing the
 * colours by `mode` where both have colour (the W3C compositing model).
 */
export function blendImage(
  output: Uint8ClampedArray,
  source: Uint8ClampedArray,
  opacity: number,
  mode: BlendMode,
): void {
  for (let offset = 0; offset < output.length; offset += 4) {
    const sourceAlpha = (source[offset + 3] / 255) * opacity;
    if (sourceAlpha <= 0) {
      continue;
    }
    const destinationAlpha = output[offset + 3] / 255;
    let r = source[offset];
    let g = source[offset + 1];
    let b = source[offset + 2];
    if (mode !== "normal" && destinationAlpha > 0) {
      const mixed = blendColor(
        mode,
        [
          output[offset] / 255,
          output[offset + 1] / 255,
          output[offset + 2] / 255,
        ],
        [r / 255, g / 255, b / 255],
      );
      r = (1 - destinationAlpha) * r + destinationAlpha * mixed[0] * 255;
      g = (1 - destinationAlpha) * g + destinationAlpha * mixed[1] * 255;
      b = (1 - destinationAlpha) * b + destinationAlpha * mixed[2] * 255;
    }
    const alpha = sourceAlpha + destinationAlpha * (1 - sourceAlpha);
    const over = (s: number, d: number): number =>
      (s * sourceAlpha + d * destinationAlpha * (1 - sourceAlpha)) / alpha;
    output[offset] = over(r, output[offset]);
    output[offset + 1] = over(g, output[offset + 1]);
    output[offset + 2] = over(b, output[offset + 2]);
    output[offset + 3] = alpha * 255;
  }
}
