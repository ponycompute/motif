import { useEffect, useState } from "react";

/** The desktop app on macOS hides its title bar and asks for this in the address. */
const INSET_TITLE_BAR =
  new URLSearchParams(window.location.search).get("titlebar") === "inset";

export interface WindowTitleBar {
  /** The top bar stands in for the title bar, so it moves the window when dragged. */
  draggable: boolean;
  /** The window's traffic lights are drawn over the top bar's left end. */
  trafficLights: boolean;
}

export function useWindowTitleBar(): WindowTitleBar {
  const [fullScreen, setFullScreen] = useState(false);
  useEffect(() => {
    if (!INSET_TITLE_BAR) {
      return;
    }
    const onFullScreen = (event: Event): void =>
      setFullScreen((event as CustomEvent<boolean>).detail === true);
    window.addEventListener("motif:fullscreen", onFullScreen);
    return () => window.removeEventListener("motif:fullscreen", onFullScreen);
  }, []);
  return {
    draggable: INSET_TITLE_BAR,
    trafficLights: INSET_TITLE_BAR && !fullScreen,
  };
}

/** This page's address without what only the desktop window needs, for sharing. */
export function shareableAddress(): string {
  const url = new URL(window.location.href);
  url.searchParams.delete("titlebar");
  return url.toString();
}

/** The last part of a path, on any platform. */
export function folderName(directory: string): string {
  return directory.split(/[\\/]/).filter(Boolean).at(-1) ?? directory;
}
