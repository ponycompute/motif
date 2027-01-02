import { packRgba, unpackRgba } from "../sprite/color-mode";

/** A change of colour that keeps alpha. Each part is optional and 0 changes nothing. */
export interface ColorAdjustment {
  /** Degrees around the colour wheel: red to green is 120. Any number; 360 is a full turn. */
  hue?: number;
  /** -100 (grey) to 100 (twice as vivid). Greys stay grey. */
  saturation?: number;
  /** -100 (black) to 100 (white). */
  lightness?: number;
}

/** An RGBA word with its hue, saturation and lightness (HSL) changed. */
export function adjustColor(
  color: number,
  { hue = 0, saturation = 0, lightness = 0 }: ColorAdjustment,
): number {
  // Going through HSL and back can be a step off, so what does not change is left alone.
  if (color === 0 || (hue % 360 === 0 && saturation === 0 && lightness === 0)) {
    return color;
  }
  const { r, g, b, a } = unpackRgba(color);
  const max = Math.max(r, g, b) / 255;
  const min = Math.min(r, g, b) / 255;
  const chroma = max - min;
  let l = (max + min) / 2;
  let s = chroma === 0 ? 0 : chroma / (1 - Math.abs(2 * l - 1));
  let h = 0;
  if (chroma > 0) {
    const [red, green, blue] = [r / 255, g / 255, b / 255];
    if (max === red) {
      h = 60 * ((green - blue) / chroma);
    } else if (max === green) {
      h = 60 * ((blue - red) / chroma + 2);
    } else {
      h = 60 * ((red - green) / chroma + 4);
    }
  }
  h = (((h + hue) % 360) + 360) % 360;
  s = Math.min(1, s * (1 + saturation / 100));
  l =
    lightness > 0 ? l + (1 - l) * (lightness / 100) : l * (1 + lightness / 100);

  const spread = s * Math.min(l, 1 - l);
  const channel = (offset: number): number => {
    const k = (offset + h / 30) % 12;
    return Math.round(
      255 * (l - spread * Math.max(-1, Math.min(k - 3, 9 - k, 1))),
    );
  };
  return packRgba(channel(0), channel(8), channel(4), a);
}
