import { TOOLS } from "../tools/tools";

const isMac =
  typeof navigator !== "undefined" &&
  /Mac|iPhone|iPad/.test(navigator.platform);

/** The modifier key as this platform writes it. */
export const MOD = isMac ? "⌘" : "Ctrl+";

/** Shift with it, in the order this platform writes them. */
export const SHIFT_MOD = isMac ? "⇧⌘" : "Ctrl+Shift+";

export interface Shortcut {
  keys: string;
  action: string;
}

/** Every keyboard shortcut, grouped as the About tab lists them. Keep in step with app.tsx. */
export const SHORTCUTS: { group: string; items: Shortcut[] }[] = [
  {
    group: "Tools",
    items: TOOLS.map((tool) => ({ keys: tool.key, action: tool.label })),
  },
  {
    group: "Drawing",
    items: [
      { keys: "Right click", action: "Paint with the secondary colour" },
      { keys: "X", action: "Swap primary and secondary colours" },
      { keys: "Alt + click", action: "Pick the colour under the cursor" },
      { keys: "Shift + click", action: "Line from the last point drawn" },
      {
        keys: "Shift + drag",
        action: "Square or circle, with Rectangle or Ellipse",
      },
      { keys: "[  /  ]", action: "Smaller / bigger brush" },
      {
        keys: "Right click (Shade)",
        action: "Step colours back toward the primary",
      },
    ],
  },
  {
    group: "Selection",
    items: [
      {
        keys: "Drag inside",
        action: "Move the selected pixels (Select, Lasso or Magic wand)",
      },
      { keys: "Shift + select", action: "Add to the selection" },
      {
        keys: `Shift + ${isMac ? "Option" : "Alt"} + select`,
        action: "Take away from the selection",
      },
      {
        keys: "Alt + drag inside",
        action: "Move a copy of the selected pixels",
      },
      {
        keys: "Arrow keys",
        action: "Nudge the selected pixels by 1 (Shift: 8)",
      },
      { keys: "Enter", action: "Place moved or pasted pixels" },
      {
        keys: "Esc",
        action:
          "Cancel a move, or clear the selection, then the selected frames",
      },
      { keys: `${MOD}C  /  ${MOD}X  /  ${MOD}V`, action: "Copy / cut / paste" },
      { keys: "Delete", action: "Erase the selected pixels" },
      { keys: `${MOD}A  /  ${MOD}D`, action: "Select all / deselect" },
      { keys: `${SHIFT_MOD}I`, action: "Invert the selection" },
      { keys: "⇧H  /  ⇧V", action: "Flip horizontally / vertically" },
      { keys: "⇧R", action: "Rotate 90° clockwise" },
      { keys: "⇧T", action: "Rotate and scale by any angle and size" },
      { keys: "⇧O", action: "Outline the drawing or the selection" },
      { keys: `${MOD}U`, action: "Adjust hue, saturation and lightness" },
    ],
  },
  {
    group: "View",
    items: [
      { keys: "Space + drag", action: "Move the view" },
      { keys: "+  /  −", action: "Zoom in / out" },
      { keys: "0", action: "Fit the sprite to the window" },
      { keys: `${MOD}'`, action: "Pixel grid on or off" },
    ],
  },
  {
    group: "Animation",
    items: [
      { keys: ",  /  .", action: "Previous / next frame" },
      { keys: "Enter", action: "Play or pause (when nothing is being moved)" },
      {
        keys: "Shift + click",
        action:
          "Select a run of frames or cels in the timeline, and edit the active layer on all of them",
      },
      {
        keys: "Drag a frame number",
        action: "Move the frame, or the selected run",
      },
      { keys: `${MOD}C  /  ${MOD}V`, action: "Copy / paste the selected cels" },
      { keys: "Click a tag", action: "Loop it; double-click to edit" },
    ],
  },
  {
    group: "Edit",
    items: [
      { keys: `${MOD}Z`, action: "Undo" },
      { keys: `${SHIFT_MOD}Z`, action: "Redo" },
      { keys: `${SHIFT_MOD}E`, action: "Export" },
      { keys: `${MOD},`, action: "Settings" },
    ],
  },
];

export const FILE_MANAGER = isMac
  ? "Show in Finder"
  : typeof navigator !== "undefined" && /Win/.test(navigator.platform)
    ? "Show in Explorer"
    : "Open folder";
