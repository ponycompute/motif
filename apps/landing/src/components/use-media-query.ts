import { useCallback, useSyncExternalStore } from "react";

/** Whether a media query matches. Null while prerendering and hydrating, when the visitor's screen is not known. */
export function useMediaQuery(media: string): boolean | null {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const query = window.matchMedia(media);
      query.addEventListener("change", onChange);
      return () => query.removeEventListener("change", onChange);
    },
    [media],
  );
  return useSyncExternalStore<boolean | null>(
    subscribe,
    () => window.matchMedia(media).matches,
    () => null,
  );
}
