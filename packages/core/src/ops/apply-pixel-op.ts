import { MotifError } from "../errors";
import type { Clip } from "../geometry/clip";
import { intersectRects, type Rect } from "../geometry/rect";
import { rasterEllipse } from "../raster/ellipse";
import { floodFill } from "../raster/flood-fill";
import { rasterLine } from "../raster/line";
import { outlinePoints } from "../raster/outline";
import { rasterRect } from "../raster/rect";
import { rotateScaleGrid } from "../raster/rotate-scale";
import { type PixelData, resolveModeColor } from "../sprite/color-mode";
import { celKey, getCel, type Sprite } from "../sprite/sprite";
import type { PixelOp, PixelPatch } from "./op";
import {
  copyRegion,
  createPixelWriter,
  type PixelWriter,
} from "./pixel-writer";

function requireIntegers(opType: string, values: Record<string, number>): void {
  for (const [name, value] of Object.entries(values)) {
    if (!Number.isInteger(value)) {
      throw new MotifError(
        "invalid_argument",
        `${opType}: ${name} must be an integer; got ${value}.`,
      );
    }
  }
}

function requireRect(opType: string, rect: Rect): void {
  requireIntegers(opType, {
    "rect.x": rect.x,
    "rect.y": rect.y,
    "rect.width": rect.width,
    "rect.height": rect.height,
  });
  if (rect.width < 1 || rect.height < 1) {
    throw new MotifError(
      "invalid_argument",
      `${opType}: rect must be at least 1x1; got ${rect.width}x${rect.height}.`,
    );
  }
}

/** Checks a colour for this sprite's colour mode and returns it as stored. */
function requireColor(sprite: Sprite, opType: string, color: number): number {
  return resolveModeColor(
    sprite.colorMode,
    sprite.palette.colors.length,
    opType,
    color,
  );
}

/** The part of an optional region that lies on the canvas. */
function requireRegion(
  sprite: Sprite,
  opType: string,
  rect: Rect | undefined,
): Rect {
  const canvas: Rect = {
    x: 0,
    y: 0,
    width: sprite.width,
    height: sprite.height,
  };
  if (!rect) {
    return canvas;
  }
  requireRect(opType, rect);
  const region = intersectRects(rect, canvas);
  if (!region) {
    throw new MotifError(
      "invalid_argument",
      `${opType}: the region is outside the ${sprite.width}x${sprite.height} canvas.`,
    );
  }
  return region;
}

function draw(
  sprite: Sprite,
  op: PixelOp,
  writer: PixelWriter,
  pixels: PixelData,
): void {
  switch (op.type) {
    case "set_pixels":
      {
        const colors = op.pixels.map((pixel) => {
          requireIntegers(op.type, { x: pixel.x, y: pixel.y });
          return requireColor(sprite, op.type, pixel.color);
        });
        op.pixels.forEach((pixel, index) => {
          writer.set(pixel.x, pixel.y, colors[index]);
        });
      }
      return;
    case "line":
      requireIntegers(op.type, {
        "from.x": op.from.x,
        "from.y": op.from.y,
        "to.x": op.to.x,
        "to.y": op.to.y,
      });
      {
        const color = requireColor(sprite, op.type, op.color);
        rasterLine(op.from, op.to, (x, y) => writer.set(x, y, color));
      }
      return;
    case "rect":
      requireRect(op.type, op.rect);
      {
        const color = requireColor(sprite, op.type, op.color);
        rasterRect(op.rect, op.filled, (x, y) => writer.set(x, y, color));
      }
      return;
    case "ellipse":
      requireRect(op.type, op.rect);
      {
        const color = requireColor(sprite, op.type, op.color);
        rasterEllipse(op.rect, op.filled, (x, y) => writer.set(x, y, color));
      }
      return;
    case "fill":
      requireIntegers(op.type, { "at.x": op.at.x, "at.y": op.at.y });
      {
        const color = requireColor(sprite, op.type, op.color);
        floodFill(pixels, sprite.width, sprite.height, op.at, (x, y) =>
          writer.set(x, y, color),
        );
      }
      return;
    case "paint_grid": {
      const { grid, at } = op;
      requireIntegers(op.type, {
        "at.x": at.x,
        "at.y": at.y,
        "grid.width": grid.width,
        "grid.height": grid.height,
      });
      if (grid.pixels.length !== grid.width * grid.height) {
        throw new MotifError(
          "invalid_grid",
          `paint_grid: a ${grid.width}x${grid.height} grid needs ${grid.width * grid.height} cells; got ${grid.pixels.length}.`,
        );
      }
      const cells = Array.from(grid.pixels, (color) =>
        requireColor(sprite, op.type, color),
      );
      for (let row = 0; row < grid.height; row++) {
        for (let column = 0; column < grid.width; column++) {
          writer.set(
            at.x + column,
            at.y + row,
            cells[row * grid.width + column],
          );
        }
      }
      return;
    }
    case "shift": {
      requireIntegers(op.type, { dx: op.dx, dy: op.dy });
      const region = requireRegion(sprite, op.type, op.rect);
      const moved = copyRegion(pixels, sprite.width, region);
      rasterRect(region, true, (x, y) => writer.set(x, y, 0));
      for (let row = 0; row < region.height; row++) {
        for (let column = 0; column < region.width; column++) {
          const color = moved[row * region.width + column];
          if (color !== 0) {
            writer.set(
              region.x + column + op.dx,
              region.y + row + op.dy,
              color,
            );
          }
        }
      }
      return;
    }
    case "flip": {
      if (op.axis !== "horizontal" && op.axis !== "vertical") {
        throw new MotifError(
          "invalid_argument",
          `flip: axis must be "horizontal" or "vertical"; got "${String(op.axis)}".`,
        );
      }
      const region = requireRegion(sprite, op.type, op.rect);
      const original = copyRegion(pixels, sprite.width, region);
      for (let row = 0; row < region.height; row++) {
        for (let column = 0; column < region.width; column++) {
          const sourceColumn =
            op.axis === "horizontal" ? region.width - 1 - column : column;
          const sourceRow =
            op.axis === "vertical" ? region.height - 1 - row : row;
          writer.set(
            region.x + column,
            region.y + row,
            original[sourceRow * region.width + sourceColumn],
          );
        }
      }
      return;
    }
    case "rotate": {
      const region = requireRegion(sprite, op.type, op.rect);
      const original = copyRegion(pixels, sprite.width, region);
      const { grid, offset } = rotateScaleGrid(
        { width: region.width, height: region.height, pixels: original },
        op,
      );
      rasterRect(region, true, (x, y) => writer.set(x, y, 0));
      for (let row = 0; row < grid.height; row++) {
        for (let column = 0; column < grid.width; column++) {
          const color = grid.pixels[row * grid.width + column];
          if (color !== 0) {
            writer.set(
              region.x + offset.x + column,
              region.y + offset.y + row,
              color,
            );
          }
        }
      }
      return;
    }
    case "replace_color": {
      const from = requireColor(sprite, op.type, op.from);
      const to = requireColor(sprite, op.type, op.to);
      const region = requireRegion(sprite, op.type, op.rect);
      rasterRect(region, true, (x, y) => {
        if (pixels[y * sprite.width + x] === from) {
          writer.set(x, y, to);
        }
      });
      return;
    }
    case "outline": {
      const { placement = "outside", corners } = op;
      if (placement !== "outside" && placement !== "inside") {
        throw new MotifError(
          "invalid_argument",
          `outline: placement must be "outside" or "inside"; got "${String(placement)}".`,
        );
      }
      const color = requireColor(sprite, op.type, op.color);
      const region = requireRegion(sprite, op.type, op.rect);
      const points = outlinePoints(pixels, sprite.width, sprite.height, {
        placement,
        corners,
        region,
      });
      for (const { x, y } of points) {
        writer.set(x, y, color);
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

export function applyPixelOp(
  sprite: Sprite,
  op: PixelOp,
  clip?: Clip,
): PixelPatch | null {
  const cel = getCel(sprite, op.target);
  const writer = createPixelWriter(
    celKey(op.target),
    cel,
    sprite.width,
    sprite.height,
    clip,
  );
  draw(sprite, op, writer, cel.pixels);
  return writer.finish();
}
