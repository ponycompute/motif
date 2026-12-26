import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { fitScale, stepZoom, type View, zoomAt } from "./viewport";

export interface Viewport {
  view: View;
  /** Attach to the canvas area; fitting measures it. */
  containerRef: React.RefObject<HTMLDivElement | null>;
  fit(): void;
  /** `at` is relative to the centre of the canvas area; the centre itself by default. */
  zoom(direction: 1 | -1, at?: { x: number; y: number }): void;
  panBy(dx: number, dy: number): void;
}

/**
 * Zoom and pan for a sprite of the given size, fitted again whenever the size changes,
 * and with the window until the user zooms or pans.
 */
export function useViewport(width: number, height: number): Viewport {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [view, setView] = useState<View>({ scale: 8, panX: 0, panY: 0 });
  /** The view is as `fit` left it, not one the user chose. */
  const fittedRef = useRef(true);

  const fit = useCallback(() => {
    const container = containerRef.current;
    if (!container || width === 0 || height === 0) {
      return;
    }
    fittedRef.current = true;
    setView({
      scale: fitScale(
        container.clientWidth,
        container.clientHeight,
        width,
        height,
      ),
      panX: 0,
      panY: 0,
    });
  }, [width, height]);

  useLayoutEffect(fit, [fit]);

  // The window only: refitting when a new layer makes the timeline taller would be a surprise.
  useEffect(() => {
    const onResize = (): void => {
      if (fittedRef.current) {
        fit();
      }
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [fit]);

  return useMemo(
    () => ({
      view,
      containerRef,
      fit,
      zoom: (direction, at = { x: 0, y: 0 }) => {
        fittedRef.current = false;
        setView((current) =>
          zoomAt(current, stepZoom(current.scale, direction), at),
        );
      },
      panBy: (dx, dy) => {
        fittedRef.current = false;
        setView((current) => ({
          ...current,
          panX: current.panX + dx,
          panY: current.panY + dy,
        }));
      },
    }),
    [view, fit],
  );
}
