import type { Settings } from "@motif/session";
import { useEffect } from "react";

/**
 * Puts the chosen theme on the page. The stylesheet's colours follow the colour scheme, so
 * "system" only has to leave the choice to the operating system.
 */
export function useDocumentTheme(
  theme: Settings["editor"]["theme"],
  enabled: boolean,
): void {
  useEffect(() => {
    if (!enabled) {
      return;
    }
    const root = document.documentElement;
    if (theme === "system") {
      delete root.dataset.theme;
    } else {
      root.dataset.theme = theme;
    }
  }, [theme, enabled]);
}
