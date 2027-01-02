import {
  Blend,
  Circle,
  Eraser,
  Grid2x2,
  Hand,
  Lasso,
  PaintBucket,
  Pencil,
  Pipette,
  type PixelIcon,
  Scissors,
  Slash,
  Square,
  SquareDashed,
  WandSparkles,
} from "../ui/pixel-icons";

export type Tool =
  | "pencil"
  | "eraser"
  | "fill"
  | "gradient"
  | "line"
  | "rect"
  | "ellipse"
  | "eyedropper"
  | "select"
  | "lasso"
  | "wand"
  | "slice"
  | "tile"
  | "hand";

export interface ToolInfo {
  id: Tool;
  label: string;
  /** The single-letter shortcut. */
  key: string;
  icon: PixelIcon;
  hint: string;
}

export const TOOLS: ToolInfo[] = [
  {
    id: "pencil",
    label: "Pencil",
    key: "B",
    icon: Pencil,
    hint: "Left click paints the primary colour, right click the secondary. Shift-click draws a line from the last point. Alt-click picks a colour.",
  },
  {
    id: "eraser",
    label: "Eraser",
    key: "E",
    icon: Eraser,
    hint: "Erases to transparent.",
  },
  {
    id: "fill",
    label: "Fill",
    key: "G",
    icon: PaintBucket,
    hint: "Fills the connected area of one colour on the active layer.",
  },
  {
    id: "gradient",
    label: "Gradient",
    key: "D",
    icon: Blend,
    hint: "Drag to fill with a dithered gradient through the palette colours from primary to secondary. It fills the selection when you start inside it, otherwise the area of one colour under the pointer.",
  },
  {
    id: "line",
    label: "Line",
    key: "L",
    icon: Slash,
    hint: "Drag to draw a straight line.",
  },
  {
    id: "rect",
    label: "Rectangle",
    key: "U",
    icon: Square,
    hint: "Drag to draw a rectangle. Shift keeps it square. Turn on Fill in the tool bar for a solid one.",
  },
  {
    id: "ellipse",
    label: "Ellipse",
    key: "O",
    icon: Circle,
    hint: "Drag to draw an ellipse. Shift keeps it a circle. Turn on Fill in the tool bar for a solid one.",
  },
  {
    id: "eyedropper",
    label: "Eyedropper",
    key: "I",
    icon: Pipette,
    hint: "Picks the colour under the cursor. Right click picks the secondary colour.",
  },
  {
    id: "select",
    label: "Select",
    key: "M",
    icon: SquareDashed,
    hint: "Drag to select a region, which also points your agent at it. Shift adds to the selection, Shift-Alt takes away from it. Drag inside the selection to move its pixels, Alt-drag to move a copy. Enter places them, Esc cancels.",
  },
  {
    id: "lasso",
    label: "Lasso",
    key: "Q",
    icon: Lasso,
    hint: "Draw a loop around the pixels to select. Shift adds to the selection, Shift-Alt takes away from it. Drag inside the selection to move its pixels.",
  },
  {
    id: "wand",
    label: "Magic wand",
    key: "W",
    icon: WandSparkles,
    hint: "Click to select the connected area of one colour on the active layer. Shift adds to the selection, Shift-Alt takes away from it. Drag inside the selection to move its pixels.",
  },
  {
    id: "slice",
    label: "Slice",
    key: "C",
    icon: Scissors,
    hint: "Drag to mark a named region for game engines: a nine-slice panel, a hit box, a pivot. Click a slice to edit it. Slices go into .aseprite files and sprite sheet data.",
  },
  {
    id: "tile",
    label: "Tile",
    key: "T",
    icon: Grid2x2,
    hint: "On a tilemap layer: click or drag to place the tile chosen in the Tiles panel, right click to clear cells. Drawing tools edit the tiles themselves.",
  },
  {
    id: "hand",
    label: "Hand",
    key: "H",
    icon: Hand,
    hint: "Drag to move the view. Holding Space does the same with any tool.",
  },
];

export function toolForKey(key: string): Tool | undefined {
  const upper = key.toUpperCase();
  return TOOLS.find((tool) => tool.key === upper)?.id;
}

/** The history label for a stroke made with a drawing tool. */
export function strokeLabel(tool: Tool): string {
  return TOOLS.find((info) => info.id === tool)?.label ?? "Draw";
}

/** Tools that make a selection, and that pick up and move the selected pixels. */
export function isSelectTool(tool: Tool): boolean {
  return tool === "select" || tool === "lasso" || tool === "wand";
}
