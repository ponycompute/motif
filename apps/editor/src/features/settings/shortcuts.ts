import { TOOLS } from "../tools/tools";

const isMac =
  typeof navigator !== "undefined" &&
  /Mac|iPhone|iPad/.test(navigator.platform);

/** The modifier key as this platform writes it. */
export const MOD = isMac ? "⌘" : "Ctrl+";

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
      { keys: "Esc", action: "Clear the selection" },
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
      { keys: "Enter", action: "Play or pause" },
    ],
  },
  {
    group: "Edit",
    items: [
      { keys: `${MOD}Z`, action: "Undo" },
      { keys: `${isMac ? "⇧⌘" : "Ctrl+Shift+"}Z`, action: "Redo" },
      { keys: `${MOD},`, action: "Settings" },
    ],
  },
];

export const FILE_MANAGER = isMac
  ? "Show in Finder"
  : typeof navigator !== "undefined" && /Win/.test(navigator.platform)
    ? "Show in Explorer"
    : "Open folder";
