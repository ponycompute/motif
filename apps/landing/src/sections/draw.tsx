import {
  applyOps,
  BLEND_MODES,
  createSprite,
  decodeRows,
  flattenFrame,
  PALETTE_PRESETS,
  rotateScaleGrid,
  type Sprite,
} from "@motif/core";
import { gradientColor, shadeColor } from "@motif/editor/ink";
import { useMemo, useRef } from "react";
import { Picture } from "../art/picture";
import { SLIME_PALETTE, slimeRows } from "../art/slime";
import { idleSlime } from "../art/sprite";
import { swordColors, swordGrid } from "../art/sword";
import { DemoTag, Feature, FeatureGrid } from "../components/feature";
import { PictureCanvas } from "../components/picture-canvas";
import { TimelineBand } from "../components/timeline-band";
import { useTicks } from "../components/use-ticks";

const FILL = "absolute inset-0 size-full object-cover";

const DUSK = ["#2b2150", "#5b3a86", "#a8508f", "#ee7f74", "#fcc57c"];

/** The gradient tool's own fill, with its end being dragged around. */
function Gradient() {
  const ref = useRef<HTMLDivElement>(null);
  const tick = useTicks(ref, 140, 6);
  const picture = useMemo(() => {
    const result = new Picture(72, 48);
    const angle = Math.PI / 2 + Math.sin(tick / 14) * 0.9;
    const reach = 22 + Math.cos(tick / 9) * 4;
    const along = { x: Math.cos(angle) * reach, y: Math.sin(angle) * reach };
    const start = { x: 36 - along.x, y: 24 - along.y };
    const end = { x: 36 + along.x, y: 24 + along.y };
    const ramp = DUSK.map((_, index) => index);
    for (let y = 0; y < 48; y++) {
      for (let x = 0; x < 72; x++) {
        result.set(x, y, DUSK[gradientColor(x, y, start, end, ramp)]);
      }
    }
    return result;
  }, [tick]);
  return (
    <div ref={ref} className="absolute inset-0">
      <PictureCanvas
        picture={picture}
        label="A dithered gradient through five colours"
        className={FILL}
      />
      <DemoTag>dithered, not blended</DemoTag>
    </div>
  );
}

const BALL = ["#fff0b8", "#fbc46a", "#f0913c", "#c8622a", "#7d3420"];
const BALL_SIZE = 40;
const PASSES = [
  { from: -0.5, to: 2.2, distance: 17 },
  { from: 2.0, to: -0.3, distance: 19 },
];
const STROKE = 12;

/** A flat ball that the shading ink darkens along its palette, one pass over the edge at a time. */
function shadingFrames(): Picture[] {
  const ramp = BALL.map((_, index) => index);
  const pixels = new Int8Array(BALL_SIZE * BALL_SIZE).fill(-1);
  const each = (visit: (x: number, y: number, at: number) => void): void => {
    for (let at = 0; at < pixels.length; at++) {
      visit(at % BALL_SIZE, Math.floor(at / BALL_SIZE), at);
    }
  };
  const middle = BALL_SIZE / 2 - 0.5;
  each((x, y, at) => {
    if ((x - middle) ** 2 + (y - middle) ** 2 < 17.5 ** 2) {
      pixels[at] = (x - 14) ** 2 + (y - 13) ** 2 < 14 ? 0 : 1;
    }
  });
  const frames: Picture[] = [];
  const keep = (): void => {
    const picture = new Picture(BALL_SIZE, BALL_SIZE);
    each((x, y, at) => {
      if (pixels[at] >= 0) {
        picture.set(x, y, BALL[pixels[at]]);
      }
    });
    frames.push(picture);
  };
  keep();
  for (const { from, to, distance } of PASSES) {
    // As in the editor, one stroke shades each pixel once however often it crosses it.
    const shaded = new Set<number>();
    for (let step = 0; step <= STROKE; step++) {
      const angle = from + ((to - from) * step) / STROKE;
      const brushX = middle + Math.cos(angle) * distance;
      const brushY = middle + Math.sin(angle) * distance;
      each((x, y, at) => {
        if (
          !shaded.has(at) &&
          (x - brushX) ** 2 + (y - brushY) ** 2 < 8.5 ** 2
        ) {
          const next = shadeColor(pixels[at], ramp, false);
          if (next !== null) {
            pixels[at] = next;
            shaded.add(at);
          }
        }
      });
      keep();
    }
  }
  return frames;
}

function Shading() {
  const ref = useRef<HTMLDivElement>(null);
  const frames = useMemo(shadingFrames, []);
  const tick = useTicks(ref, 110, frames.length - 1) % (frames.length + 14);
  return (
    <div ref={ref} className="grid size-full place-items-center">
      <PictureCanvas
        picture={frames[Math.min(tick, frames.length - 1)]}
        label="A ball being shaded"
        className="size-[200px]"
      />
      <span className="absolute right-3 top-1/2 flex -translate-y-1/2 flex-col border border-line">
        {BALL.map((color) => (
          <span key={color} className="size-6" style={{ background: color }} />
        ))}
      </span>
    </div>
  );
}

function Rotation() {
  const ref = useRef<HTMLDivElement>(null);
  const tick = useTicks(ref, 180, 3);
  const angle = (tick * 10) % 360;
  const sources = useMemo(
    () => ({ grid: swordGrid(), colors: swordColors() }),
    [],
  );
  const turned = (smooth: boolean): Picture => {
    const { grid } = rotateScaleGrid(sources.grid, { angle, smooth });
    const picture = new Picture(26, 26);
    picture.grid(
      grid,
      sources.colors,
      Math.round((26 - grid.width) / 2),
      Math.round((26 - grid.height) / 2),
    );
    return picture;
  };
  return (
    <div ref={ref} className="flex w-full justify-center gap-5 px-4 pb-5">
      {[false, true].map((smooth) => (
        <figure key={String(smooth)} className="text-center">
          <PictureCanvas
            picture={turned(smooth)}
            label={
              smooth ? "A sword turned smoothly" : "A sword turned plainly"
            }
            className="checker w-[143px] border border-line"
          />
          <figcaption className="mt-1.5 font-pixel text-[13px]">
            {smooth ? "smooth edges" : "plain"}
          </figcaption>
        </figure>
      ))}
      <DemoTag>{angle}°</DemoTag>
    </div>
  );
}

/** A wave pattern drawn a few pixels at a time, on a tile that repeats around the canvas. */
const PATTERN = [
  "2222333322222222",
  "2233111133222222",
  "2311222211322222",
  "3122222222133222",
  "1222222222211333",
  "2222222222222111",
  "2222222222222222",
  "2222222222222222",
  "2222222222223333",
  "3322222222331111",
  "1133222223112222",
  "2211322231222222",
  "2222133312222222",
  "2222211122222222",
  "2222222222222222",
  "2222222222222222",
];
const WAVES = ["", "#e8fbff", "#2f86c9", "#7cc4ea"];

function Tiling() {
  const ref = useRef<HTMLDivElement>(null);
  const tick = useTicks(ref, 90, 40) % 60;
  const picture = useMemo(() => {
    const result = new Picture(48, 32);
    for (let y = 0; y < 32; y++) {
      for (let x = 0; x < 48; x++) {
        // The canvas sits in the middle; the drawing reaches columns from left to right.
        const column = x % 16;
        const cell = Number(PATTERN[(y + 8) % 16][column]);
        result.set(x, y, WAVES[column < tick / 2 ? cell : 2]);
      }
    }
    return result;
  }, [tick]);
  return (
    <div ref={ref} className="absolute inset-0">
      <PictureCanvas
        picture={picture}
        label="A wave tile repeating without a seam"
        className="absolute inset-0 size-full"
      />
      <span className="absolute left-1/3 top-1/4 h-1/2 w-1/3 border-2 border-black outline-1 outline-white" />
      <DemoTag>tiled both ways</DemoTag>
    </div>
  );
}

const LOOKS = [
  { name: "Original", colors: null },
  ...["Handheld green 4", "Warm 8", "1-bit", "RGB 27 (3 levels)"].flatMap(
    (name) => PALETTE_PRESETS.filter((preset) => preset.name === name),
  ),
];

function Palettes() {
  const ref = useRef<HTMLDivElement>(null);
  const tick = useTicks(ref, 1300);
  const look = LOOKS[tick % LOOKS.length];
  const original = useMemo(() => {
    const picture = new Picture(48, 32);
    const slime = idleSlime();
    const ramp = [4, 3, 2, 1];
    for (let y = 0; y < 32; y++) {
      for (let x = 0; x < 48; x++) {
        const at = gradientColor(x, y, { x: 0, y: 30 }, { x: 0, y: 0 }, ramp);
        picture.set(x, y, y > 23 ? "#4b2c3a" : DUSK[at]);
      }
    }
    picture.image(flattenFrame(slime, "F1"), 32, 32, 8, 1);
    return picture;
  }, []);
  const picture = useMemo(
    () => (look.colors ? original.inPalette(look.colors) : original),
    [look, original],
  );
  return (
    <div ref={ref} className="absolute inset-0">
      <PictureCanvas
        picture={picture}
        label="The same scene in different palettes"
        className={FILL}
      />
      <DemoTag>{look.name}</DemoTag>
    </div>
  );
}

const MODES = ["multiply", "screen", "overlay", "color_dodge", "difference"];

/** A slime with a light painted on the layer above it, in each blend mode. */
function litSlime(): Sprite {
  const sprite = createSprite({
    id: "landing-blend",
    name: "Blend",
    width: 32,
    height: 32,
    palette: [...SLIME_PALETTE, "#3b2f7d", "#b8518a", "#ffd27a"],
  });
  applyOps(sprite, [
    {
      type: "paint_grid",
      target: { layer: "L1", frame: "F1" },
      at: { x: 0, y: 0 },
      grid: decodeRows(slimeRows("shadow"), "compact"),
    },
    { type: "add_layer", name: "Light" },
  ]);
  // Three bands of light, so one look shows a dark, a middle and a light colour.
  const pixels = Array.from({ length: 32 * 32 }, (_, at) => ({
    x: at % 32,
    y: Math.floor(at / 32),
    color: SLIME_PALETTE.length + 1 + Math.floor((at % 32) / 11),
  }));
  applyOps(sprite, [
    { type: "set_pixels", target: { layer: "L2", frame: "F1" }, pixels },
  ]);
  return sprite;
}

function Blending() {
  const ref = useRef<HTMLDivElement>(null);
  const tick = useTicks(ref, 1200);
  const mode =
    BLEND_MODES.find((each) => each === MODES[tick % MODES.length]) ?? "normal";
  const picture = useMemo(() => {
    const sprite = litSlime();
    applyOps(sprite, [{ type: "update_layer", layer: "L2", blendMode: mode }]);
    return { width: 32, height: 32, rgba: flattenFrame(sprite, "F1") };
  }, [mode]);
  return (
    <div ref={ref} className="grid size-full place-items-center">
      <PictureCanvas
        picture={picture}
        label={`A light layer blended over a slime with ${mode}`}
        className="checker size-[192px] border border-line"
      />
      <DemoTag>{mode.replace("_", " ")}</DemoTag>
    </div>
  );
}

export function Draw() {
  return (
    <section>
      <TimelineBand
        id="draw"
        tag="Draw"
        title="A full pixel editor,"
        aside="with or without an agent."
        color="#fbc46a"
      />
      <FeatureGrid>
        <Feature
          title="Gradients that stay in palette"
          text="Drag a gradient and Motif dithers between your colours. Brushes and fills dither too."
        >
          <Gradient />
        </Feature>
        <Feature
          title="Shading ink"
          text="Brush over a shape to move its colours one step darker or lighter along your palette."
        >
          <Shading />
        </Feature>
        <Feature
          title="Turn by any angle"
          text="Rotate and scale a selection, with smoothing made for pixel art so thin lines hold together."
        >
          <Rotation />
        </Feature>
        <Feature
          title="Seamless patterns"
          text="Tile mode repeats the canvas around itself while you draw, so seams show up at once."
        >
          <Tiling />
        </Feature>
        <Feature
          title="Palettes, or none"
          text="Load .gpl, .pal and .hex files or a preset, and recolour a whole sprite. Or work in full RGB or grayscale."
        >
          <Palettes />
        </Feature>
        <Feature
          title="Groups and blend modes"
          text={`Put layers in groups and blend them ${BLEND_MODES.length} ways. Lasso, magic wand, mirror drawing and reference layers are here too.`}
        >
          <Blending />
        </Feature>
      </FeatureGrid>
    </section>
  );
}
