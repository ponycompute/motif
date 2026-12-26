import {
  nearestPaletteIndex,
  type PixelGrid,
  packRgba,
  parseHexColor,
} from "@motif/core";

/** A small RGBA picture the feature demos compose their frames in. */
export class Picture {
  readonly rgba: Uint8ClampedArray<ArrayBuffer>;

  constructor(
    readonly width: number,
    readonly height: number,
  ) {
    this.rgba = new Uint8ClampedArray(width * height * 4);
  }

  set(x: number, y: number, color: string): void {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) {
      return;
    }
    const { r, g, b, a } = parseHexColor(color);
    this.rgba.set([r, g, b, a], (y * this.width + x) * 4);
  }

  /** Puts an image on top, leaving what is under its see-through pixels. */
  image(
    rgba: ArrayLike<number>,
    width: number,
    height: number,
    left: number,
    top: number,
  ): void {
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const from = (y * width + x) * 4;
        const toX = left + x;
        const toY = top + y;
        const alpha = rgba[from + 3] / 255;
        if (
          alpha === 0 ||
          toX < 0 ||
          toY < 0 ||
          toX >= this.width ||
          toY >= this.height
        ) {
          continue;
        }
        const to = (toY * this.width + toX) * 4;
        const under = this.rgba[to + 3] / 255;
        const out = alpha + under * (1 - alpha);
        for (let part = 0; part < 3; part++) {
          this.rgba[to + part] =
            (rgba[from + part] * alpha +
              this.rgba[to + part] * under * (1 - alpha)) /
            out;
        }
        this.rgba[to + 3] = out * 255;
      }
    }
  }

  /** Puts a grid of palette indices on top. */
  grid(
    grid: PixelGrid,
    colors: readonly string[],
    left: number,
    top: number,
  ): void {
    grid.pixels.forEach((index, at) => {
      if (index !== 0) {
        const x = at % grid.width;
        this.set(left + x, top + (at - x) / grid.width, colors[index]);
      }
    });
  }

  /** The same picture with every pixel in the nearest of these colours. */
  inPalette(colors: readonly string[]): Picture {
    const palette = ["#00000000", ...colors];
    const result = new Picture(this.width, this.height);
    for (let at = 0; at < this.rgba.length; at += 4) {
      const [r, g, b, a] = this.rgba.subarray(at, at + 4);
      const {
        r: nr,
        g: ng,
        b: nb,
      } = parseHexColor(
        palette[nearestPaletteIndex(palette, packRgba(r, g, b, a))],
      );
      result.rgba.set([nr, ng, nb, a === 0 ? 0 : 255], at);
    }
    return result;
  }
}
