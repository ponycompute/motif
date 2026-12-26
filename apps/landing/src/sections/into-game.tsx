import { buildSpriteSheet, restorePixelGrid } from "@motif/codecs";
import { applyOps, createSprite, flattenFrame, type Sprite } from "@motif/core";
import { useMemo, useRef } from "react";
import {
  siAseprite,
  siBevy,
  siGamemaker,
  siGodotengine,
  siUnity,
} from "simple-icons";
import { looksGenerated } from "../art/generated";
import { hopSlime } from "../art/hop";
import { Picture } from "../art/picture";
import { SLIME_PALETTE, slimeRows } from "../art/slime";
import {
  GROUND_COLORS,
  GROUND_TILES,
  SOIL_TILE,
  TILE_SIZE,
} from "../art/tiles";
import { BrandIcon } from "../components/brand-icon";
import { Feature, FeatureGrid } from "../components/feature";
import { PictureCanvas } from "../components/picture-canvas";
import { TimelineBand } from "../components/timeline-band";
import { useTicks } from "../components/use-ticks";

const COLUMNS = 9;
const ROWS = 6;
/** Heights of the ground in tiles, column by column. */
const LEVEL = [2, 2, 3, 3, 3, 1, 1, 2, 2];
const PLACES = LEVEL.flatMap((height, column) =>
  Array.from({ length: height }, (_, depth) => ({
    column,
    row: ROWS - height + depth,
    tile: depth === 0 ? (column % GROUND_TILES.length) + 1 : 4,
  })),
);
/** The same three grass colours once the tiles are redrawn. */
const SNOW = ["#ffffff", "#dcecfb", "#a9c6e8"];

/** A level placed tile by tile, whose grass tiles are then redrawn as snow. */
function levelAt(placed: number, snow: boolean): Sprite {
  const sprite = createSprite({
    id: "landing-level",
    name: "Level",
    width: COLUMNS * TILE_SIZE,
    height: ROWS * TILE_SIZE,
    palette: [...GROUND_COLORS, ...SNOW],
  });
  const pixels = (rows: string[]): number[] =>
    [...rows.join("")].map((cell) => {
      const color = Number(cell);
      return snow && color <= SNOW.length
        ? color + GROUND_COLORS.length
        : color;
    });
  applyOps(sprite, [
    {
      type: "add_tileset",
      name: "Ground",
      tileWidth: TILE_SIZE,
      tileHeight: TILE_SIZE,
    },
    { type: "add_layer", name: "Map", tileset: "T1" },
    ...[...GROUND_TILES, SOIL_TILE].map((rows) => ({
      type: "set_tile" as const,
      tileset: "T1",
      pixels: pixels(rows),
    })),
    {
      type: "set_tiles",
      target: { layer: "L2", frame: "F1" },
      cells: PLACES.slice(0, placed),
    },
  ]);
  return sprite;
}

function Tilemap() {
  const ref = useRef<HTMLDivElement>(null);
  const length = PLACES.length + 26;
  const tick = useTicks(ref, 150, PLACES.length) % length;
  const placed = Math.min(PLACES.length, Math.max(1, tick));
  const snow = tick > PLACES.length + 10;
  const picture = useMemo(() => {
    const result = new Picture(COLUMNS * TILE_SIZE, ROWS * TILE_SIZE);
    result.image(
      flattenFrame(levelAt(placed, snow), "F1"),
      result.width,
      result.height,
      0,
      0,
    );
    return result;
  }, [placed, snow]);
  return (
    <div ref={ref} className="absolute inset-0 bg-[#a4d3f6]">
      <PictureCanvas
        picture={picture}
        label="A level being built from ground tiles"
        className="absolute inset-0 size-full object-cover object-bottom"
      />
      <span className="absolute left-2 top-2 flex gap-1 border border-line bg-surface p-1">
        {[...GROUND_TILES, SOIL_TILE].map((rows, index) => (
          <Tile
            // biome-ignore lint/suspicious/noArrayIndexKey: a fixed set of tiles.
            key={index}
            rows={rows}
            snow={snow}
          />
        ))}
      </span>
    </div>
  );
}

function Tile({ rows, snow }: { rows: string[]; snow: boolean }) {
  const picture = useMemo(() => {
    const result = new Picture(TILE_SIZE, TILE_SIZE);
    const colors = snow
      ? [...SNOW, ...GROUND_COLORS.slice(SNOW.length)]
      : GROUND_COLORS;
    rows.forEach((row, y) => {
      [...row].forEach((cell, x) => {
        result.set(x, y, colors[Number(cell) - 1]);
      });
    });
    return result;
  }, [rows, snow]);
  return <PictureCanvas picture={picture} label="" className="size-6" />;
}

const PANEL = [
  ".1111111111.",
  "133333333331",
  "132222222231",
  "132222222231",
  "132222222231",
  "132222222231",
  "132222222231",
  "132222222231",
  "132222222231",
  "134444444431",
  "144444444441",
  ".1111111111.",
];
const PANEL_COLORS = ["", "#2b2150", "#5b3a86", "#d3a4f7", "#3f2868"];
const CORNER = 3;

/** The panel at any size: corners keep theirs, and the middle of each edge stretches. */
function panelAt(width: number, height: number): Picture {
  const picture = new Picture(width, height);
  const from = (at: number, size: number): number =>
    at < CORNER
      ? at
      : at >= size - CORNER
        ? PANEL.length - (size - at)
        : CORNER + ((at - CORNER) % (PANEL.length - CORNER * 2));
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const cell = PANEL[from(y, height)][from(x, width)];
      if (cell !== ".") {
        picture.set(x, y, PANEL_COLORS[Number(cell)]);
      }
    }
  }
  return picture;
}

function NineSlice() {
  const ref = useRef<HTMLDivElement>(null);
  const tick = useTicks(ref, 90, 12);
  const width = Math.round(34 + Math.sin(tick / 11) * 12);
  const height = Math.round(24 + Math.sin(tick / 7) * 8);
  const panel = useMemo(() => panelAt(width, height), [width, height]);
  const source = useMemo(() => panelAt(PANEL.length, PANEL.length), []);
  return (
    <div ref={ref} className="flex size-full items-center gap-4 px-5">
      <div className="relative size-[72px] shrink-0">
        <PictureCanvas
          picture={source}
          label="A small panel, sliced in nine"
          className="size-full"
        />
        {["left-1/4", "left-3/4"].map((side) => (
          <span
            key={side}
            className={`absolute -bottom-2 -top-2 w-px bg-[#ff6b9a] ${side}`}
          />
        ))}
        {["top-1/4", "top-3/4"].map((side) => (
          <span
            key={side}
            className={`absolute -left-2 -right-2 h-px bg-[#ff6b9a] ${side}`}
          />
        ))}
      </div>
      <div className="grid min-w-0 flex-1 place-items-center">
        <PictureCanvas
          picture={panel}
          label="The same panel, stretched"
          className="max-w-full"
          width={width * 5}
        />
      </div>
    </div>
  );
}

/** The slime cropped to its body, as an image generator might be asked for it. */
function slimeArt() {
  const width = 24;
  const height = 19;
  const picture = new Picture(width, height);
  slimeRows("eyes")
    .slice(7, 7 + height)
    .forEach((row, y) => {
      [...row.slice(4, 4 + width)].forEach((cell, x) => {
        if (cell !== ".") {
          picture.set(x, y, SLIME_PALETTE[Number(cell) - 1]);
        }
      });
    });
  return { width, height, rgba: new Uint8Array(picture.rgba) };
}

function Restore() {
  const { before, after } = useMemo(() => {
    const image = looksGenerated(slimeArt(), 7.4);
    return {
      before: image,
      after: restorePixelGrid(image, { transparentBackground: true }),
    };
  }, []);
  return (
    <div className="grid w-full grid-cols-2 gap-4 px-5">
      <figure>
        <PictureCanvas
          picture={before}
          label="A noisy slime with uneven pixels, as an image generator makes it"
          className="w-full border border-line"
        />
        <figcaption className="mt-2 font-mono text-[12px] leading-tight">
          {before.width}×{before.height}, noisy
        </figcaption>
      </figure>
      <figure>
        <PictureCanvas
          picture={after.image}
          label="The same slime at its true resolution"
          className="checker w-full border border-line"
        />
        <figcaption className="mt-2 font-mono text-[12px] leading-tight">
          {after.image.width}×{after.image.height}, {after.colors} colours
        </figcaption>
      </figure>
    </div>
  );
}

function Sheet() {
  const { sheet, cell } = useMemo(() => {
    const result = buildSpriteSheet(hopSlime(), {
      imageName: "slime.png",
      columns: 6,
    });
    return { sheet: result, cell: result.metadata.frames[1] };
  }, []);
  const { x, y, w, h } = cell.frame;
  return (
    <div className="w-full px-5">
      <PictureCanvas
        picture={sheet}
        label="A sprite sheet of six hop frames"
        className="checker w-full border border-line"
      />
      <pre className="mt-3 overflow-hidden border border-line bg-surface px-3 py-2 font-mono text-[11px] leading-[1.6] text-muted">
        {`"frame": {"x":${x},"y":${y},"w":${w},"h":${h}},\n"duration": ${cell.duration},\n"frameTags": [{"name":"hop"}]`}
      </pre>
      <div className="mt-3 flex items-center justify-center gap-5">
        {[siGodotengine, siUnity, siGamemaker, siBevy].map((icon) => (
          <BrandIcon key={icon.slug} icon={icon} size={20} />
        ))}
      </div>
    </div>
  );
}

function Files() {
  return (
    <div className="flex w-full flex-col items-center gap-5 px-4">
      <BrandIcon icon={siAseprite} size={52} />
      <div className="flex flex-wrap justify-center gap-1 font-mono text-[11.5px]">
        {[".aseprite", ".ase", ".pxo", ".png", ".gif"].map((extension) => (
          <span
            key={extension}
            className="border border-line bg-surface px-1.5 py-1"
          >
            {extension}
          </span>
        ))}
      </div>
    </div>
  );
}

function Rebuild() {
  return (
    <pre className="mx-5 w-full max-w-[290px] border border-line bg-surface p-4 font-mono text-[12.5px] leading-[1.8] shadow-[3px_3px_0_var(--line)]">
      <span className="text-human">$ </span>motif export{"\n"}
      <span className="text-muted">
        assets/slime.png{"\n"}assets/slime.json{"\n"}assets/slime.gif{"\n"}
        assets/ground-tiles.png
      </span>
    </pre>
  );
}

export function IntoGame() {
  return (
    <section>
      <TimelineBand
        id="game"
        tag="Into your game"
        title="From the canvas to the engine,"
        aside="without the busywork."
        color="#a4d3f6"
      />
      <FeatureGrid>
        <Feature
          title="Tilemaps and tilesets"
          text="Build levels from tiles, flipped or turned. Redraw one tile and it changes everywhere it is used."
        >
          <Tilemap />
        </Feature>
        <Feature
          title="Nine-slice panels"
          text="Mark slices with a stretchable centre and a pivot. They travel with the sprite sheet's data."
        >
          <NineSlice />
        </Feature>
        <Feature
          title="Rescue AI images"
          text="Open an AI-generated picture of pixel art and Motif finds its real grid, cleans the colours and clears the background."
        >
          <Restore />
        </Feature>
        <Feature
          title="Sheets engines can read"
          text="PNG sheets with frames, durations, tags and slices as JSON in Aseprite's layout. Trim, pad and pack them as you like."
        >
          <Sheet />
        </Feature>
        <Feature
          title="Works with Aseprite"
          text="Opens .aseprite files with layers, groups, tags and tilemaps, and saves them back. Pixelorama, PNG and GIF open too."
        >
          <Files />
        </Feature>
        <Feature
          title="Export again, every build"
          text={
            <>
              Motif remembers your exports.{" "}
              <code className="font-mono text-[13.5px] text-ink">
                motif export
              </code>{" "}
              rewrites them from a script or CI, with no editor open.
            </>
          }
        >
          <Rebuild />
        </Feature>
      </FeatureGrid>
    </section>
  );
}
