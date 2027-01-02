import type { SVGProps } from "react";
import { FULL_SIZE, FULL_SIZE_ICONS } from "./full-size-icons";
import { PIXEL_ICONS, type PixelIconName } from "./pixel-bitmaps";

const GRID = 12;

export interface PixelIconProps
  extends Omit<SVGProps<SVGSVGElement>, "ref" | "width" | "height" | "name"> {
  /** The box the icon sits in, in CSS pixels. */
  size?: number;
}

export type PixelIcon = (props: PixelIconProps) => React.JSX.Element;

/** One rectangle per run of lit pixels in a row. */
function bitmapPath(rows: readonly string[]): string {
  let d = "";
  rows.forEach((row, y) => {
    for (const run of row.matchAll(/#+/g)) {
      const width = run[0].length;
      d += `M${run.index} ${y}h${width}v1h-${width}z`;
    }
  });
  return d;
}

const PATHS = new Map(
  Object.entries(PIXEL_ICONS).map(([name, rows]) => [name, bitmapPath(rows)]),
);

/**
 * Draws one icon at 24 px where it fits, the size it was designed for, and at 12 px beside
 * small text. Both land on whole pixels, so edges stay sharp on every screen.
 * Icons are decoration: the button or text beside them carries the name.
 */
function Glyph({
  name,
  size = 16,
  ...props
}: PixelIconProps & { name: PixelIconName }) {
  const fullSize = size >= FULL_SIZE ? FULL_SIZE_ICONS[name] : undefined;
  const grid = fullSize ? FULL_SIZE : GRID;
  const scale = Math.max(1, Math.floor(size / grid));
  const view = size / scale;
  const offset = Math.floor((view - grid) / 2);
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox={`${-offset} ${-offset} ${view} ${view}`}
      fill="currentColor"
      shapeRendering="crispEdges"
      {...props}
    >
      <path d={fullSize ?? PATHS.get(name)} />
    </svg>
  );
}

export const ArrowDown: PixelIcon = (props) => (
  <Glyph {...props} name="ArrowDown" />
);
export const ArrowLeftRight: PixelIcon = (props) => (
  <Glyph {...props} name="ArrowLeftRight" />
);
export const ArrowUp: PixelIcon = (props) => (
  <Glyph {...props} name="ArrowUp" />
);
export const Blend: PixelIcon = (props) => <Glyph {...props} name="Blend" />;
export const Bot: PixelIcon = (props) => <Glyph {...props} name="Bot" />;
export const Check: PixelIcon = (props) => <Glyph {...props} name="Check" />;
export const ChevronDown: PixelIcon = (props) => (
  <Glyph {...props} name="ChevronDown" />
);
export const ChevronRight: PixelIcon = (props) => (
  <Glyph {...props} name="ChevronRight" />
);
export const Circle: PixelIcon = (props) => <Glyph {...props} name="Circle" />;
export const CircleAlert: PixelIcon = (props) => (
  <Glyph {...props} name="CircleAlert" />
);
export const CircleCheck: PixelIcon = (props) => (
  <Glyph {...props} name="CircleCheck" />
);
export const CircleDashed: PixelIcon = (props) => (
  <Glyph {...props} name="CircleDashed" />
);
export const CircleX: PixelIcon = (props) => (
  <Glyph {...props} name="CircleX" />
);
export const Copy: PixelIcon = (props) => <Glyph {...props} name="Copy" />;
export const Droplet: PixelIcon = (props) => (
  <Glyph {...props} name="Droplet" />
);
export const Eraser: PixelIcon = (props) => <Glyph {...props} name="Eraser" />;
export const Eye: PixelIcon = (props) => <Glyph {...props} name="Eye" />;
export const EyeOff: PixelIcon = (props) => <Glyph {...props} name="EyeOff" />;
export const Download: PixelIcon = (props) => (
  <Glyph {...props} name="Download" />
);
export const FilePlus: PixelIcon = (props) => (
  <Glyph {...props} name="FilePlus" />
);
export const FlipHorizontal2: PixelIcon = (props) => (
  <Glyph {...props} name="FlipHorizontal2" />
);
export const FlipVertical2: PixelIcon = (props) => (
  <Glyph {...props} name="FlipVertical2" />
);
export const Folder: PixelIcon = (props) => <Glyph {...props} name="Folder" />;
export const FolderOpen: PixelIcon = (props) => (
  <Glyph {...props} name="FolderOpen" />
);
export const FolderPlus: PixelIcon = (props) => (
  <Glyph {...props} name="FolderPlus" />
);
export const Ghost: PixelIcon = (props) => <Glyph {...props} name="Ghost" />;
export const Grid2x2: PixelIcon = (props) => (
  <Glyph {...props} name="Grid2x2" />
);
export const Grid2x2Plus: PixelIcon = (props) => (
  <Glyph {...props} name="Grid2x2Plus" />
);
export const Grid3x3: PixelIcon = (props) => (
  <Glyph {...props} name="Grid3x3" />
);
export const Hand: PixelIcon = (props) => <Glyph {...props} name="Hand" />;
export const Flatten: PixelIcon = (props) => (
  <Glyph {...props} name="Flatten" />
);
export const ImagePlus: PixelIcon = (props) => (
  <Glyph {...props} name="ImagePlus" />
);
export const Info: PixelIcon = (props) => <Glyph {...props} name="Info" />;
export const Lasso: PixelIcon = (props) => <Glyph {...props} name="Lasso" />;
export const Link: PixelIcon = (props) => <Glyph {...props} name="Link" />;
export const Link2: PixelIcon = (props) => <Glyph {...props} name="Link2" />;
export const LoaderCircle: PixelIcon = (props) => (
  <Glyph {...props} name="LoaderCircle" />
);
export const Maximize: PixelIcon = (props) => (
  <Glyph {...props} name="Maximize" />
);
export const MessageSquare: PixelIcon = (props) => (
  <Glyph {...props} name="MessageSquare" />
);
export const Minus: PixelIcon = (props) => <Glyph {...props} name="Minus" />;
export const Outline: PixelIcon = (props) => (
  <Glyph {...props} name="Outline" />
);
export const PaintBucket: PixelIcon = (props) => (
  <Glyph {...props} name="PaintBucket" />
);
export const Pause: PixelIcon = (props) => <Glyph {...props} name="Pause" />;
export const Pencil: PixelIcon = (props) => <Glyph {...props} name="Pencil" />;
export const Pipette: PixelIcon = (props) => (
  <Glyph {...props} name="Pipette" />
);
export const Play: PixelIcon = (props) => <Glyph {...props} name="Play" />;
export const Plus: PixelIcon = (props) => <Glyph {...props} name="Plus" />;
export const Redo2: PixelIcon = (props) => <Glyph {...props} name="Redo2" />;
export const Repeat: PixelIcon = (props) => <Glyph {...props} name="Repeat" />;
export const RotateCcw: PixelIcon = (props) => (
  <Glyph {...props} name="RotateCcw" />
);
export const RotateCw: PixelIcon = (props) => (
  <Glyph {...props} name="RotateCw" />
);
export const Scaling: PixelIcon = (props) => (
  <Glyph {...props} name="Scaling" />
);
export const Scissors: PixelIcon = (props) => (
  <Glyph {...props} name="Scissors" />
);
export const Send: PixelIcon = (props) => <Glyph {...props} name="Send" />;
export const Settings: PixelIcon = (props) => (
  <Glyph {...props} name="Settings" />
);
export const SkipBack: PixelIcon = (props) => (
  <Glyph {...props} name="SkipBack" />
);
export const SkipForward: PixelIcon = (props) => (
  <Glyph {...props} name="SkipForward" />
);
export const Slash: PixelIcon = (props) => <Glyph {...props} name="Slash" />;
export const SlidersHorizontal: PixelIcon = (props) => (
  <Glyph {...props} name="SlidersHorizontal" />
);
export const Square: PixelIcon = (props) => <Glyph {...props} name="Square" />;
export const SquareDashed: PixelIcon = (props) => (
  <Glyph {...props} name="SquareDashed" />
);
export const StepBack: PixelIcon = (props) => (
  <Glyph {...props} name="StepBack" />
);
export const StepForward: PixelIcon = (props) => (
  <Glyph {...props} name="StepForward" />
);
export const SwatchBook: PixelIcon = (props) => (
  <Glyph {...props} name="SwatchBook" />
);
export const Tag: PixelIcon = (props) => <Glyph {...props} name="Tag" />;
export const Trash: PixelIcon = (props) => <Glyph {...props} name="Trash" />;
export const Undo2: PixelIcon = (props) => <Glyph {...props} name="Undo2" />;
export const Unlink: PixelIcon = (props) => <Glyph {...props} name="Unlink" />;
export const User: PixelIcon = (props) => <Glyph {...props} name="User" />;
export const WandSparkles: PixelIcon = (props) => (
  <Glyph {...props} name="WandSparkles" />
);
export const X: PixelIcon = (props) => <Glyph {...props} name="X" />;
export const ZoomIn: PixelIcon = (props) => <Glyph {...props} name="ZoomIn" />;
export const ZoomOut: PixelIcon = (props) => (
  <Glyph {...props} name="ZoomOut" />
);
