/**
 * On macOS the window has no title bar of its own: the traffic lights sit in the editor's
 * top bar, which the page makes draggable. Other platforms keep the system frame.
 */
export function usesInsetTitleBar(platform: NodeJS.Platform): boolean {
  return platform === "darwin";
}

/** Vertically centred in the editor's 44 px top bar. */
export const TRAFFIC_LIGHT_POSITION = { x: 16, y: 15 };

/** Tells the editor page to leave room for the traffic lights and make its top bar draggable. */
export function editorUrlForWindow(
  editorUrl: string,
  platform: NodeJS.Platform,
): string {
  if (!usesInsetTitleBar(platform)) {
    return editorUrl;
  }
  const url = new URL(editorUrl);
  url.searchParams.set("titlebar", "inset");
  return url.toString();
}

/** In full screen the traffic lights are hidden, so the page can use their space again. */
export function fullScreenScript(fullScreen: boolean): string {
  return `window.dispatchEvent(new CustomEvent("motif:fullscreen", { detail: ${fullScreen} }))`;
}
