/** Whole-number zoom levels, so every sprite pixel covers the same number of screen pixels. */
export const ZOOM_LEVELS = [
  1, 2, 3, 4, 5, 6, 8, 10, 12, 16, 20, 24, 32, 40, 48, 64,
] as const;

const MIN_ZOOM = ZOOM_LEVELS[0];
const MAX_ZOOM = ZOOM_LEVELS[ZOOM_LEVELS.length - 1];

/** How the sprite sits in the canvas area: its zoom, and its offset from the centre. */
export interface View {
  scale: number;
  panX: number;
  panY: number;
}

/** The largest whole zoom at which the sprite fits, with some margin around it. */
export function fitScale(
  availableWidth: number,
  availableHeight: number,
  width: number,
  height: number,
): number {
  const fits = Math.floor(
    Math.min(availableWidth / width, availableHeight / height) * 0.85,
  );
  return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, fits));
}

/** The next zoom level in or out from `scale`, which need not be one of the levels. */
export function stepZoom(scale: number, direction: 1 | -1): number {
  if (direction > 0) {
    return ZOOM_LEVELS.find((level) => level > scale) ?? MAX_ZOOM;
  }
  return [...ZOOM_LEVELS].reverse().find((level) => level < scale) ?? MIN_ZOOM;
}

/**
 * Zooms to `scale` keeping the sprite pixel under `point` where it is. `point` is relative
 * to the centre of the canvas area.
 */
export function zoomAt(
  view: View,
  scale: number,
  point: { x: number; y: number },
): View {
  const ratio = scale / view.scale;
  return {
    scale,
    panX: Math.round(point.x - (point.x - view.panX) * ratio),
    panY: Math.round(point.y - (point.y - view.panY) * ratio),
  };
}
