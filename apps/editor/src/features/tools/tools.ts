import {
  Eraser,
  Hand,
  type LucideIcon,
  PaintBucket,
  Pencil,
  Pipette,
  Slash,
  Square,
  SquareDashed,
} from "lucide-react";

export type Tool =
  | "pencil"
  | "eraser"
  | "fill"
  | "line"
  | "rect"
  | "eyedropper"
  | "select"
  | "hand";

export interface ToolInfo {
  id: Tool;
  label: string;
  /** The single-letter shortcut, as Aseprite assigns it where Aseprite has the tool. */
  key: string;
  icon: LucideIcon;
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
    hint: "Drag to draw a rectangle outline.",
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
    hint: "Marks a region to point your agent at. Esc clears it.",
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
