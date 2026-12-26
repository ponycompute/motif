/**
 * Screen pixels per CSS pixel, or 1 when that is not a whole number (a zoomed page, some
 * Windows displays), where nothing lands on whole screen pixels anyway.
 */
export function deviceScale(): number {
  const ratio = globalThis.devicePixelRatio;
  return Number.isInteger(ratio) && ratio > 0 ? ratio : 1;
}

/** Calls back when the window moves to a screen of another density, or the page is zoomed. */
export function watchDeviceScale(onChange: () => void): () => void {
  let query: MediaQueryList;
  const listen = () => {
    query = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
    query.addEventListener("change", changed, { once: true });
  };
  const changed = () => {
    listen();
    onChange();
  };
  listen();
  return () => query.removeEventListener("change", changed);
}
