/** What the window does with a URL the editor page navigates to or tries to open. */
export type NavigationAction = "stay" | "open-externally" | "block";

const EXTERNAL_PROTOCOLS = new Set(["http:", "https:", "mailto:"]);

/**
 * The window only ever shows its project's editor. Web links go to the default browser;
 * anything else (file:, custom schemes) is dropped rather than handed to the system.
 */
export function navigationAction(
  url: string,
  editorOrigin: string,
): NavigationAction {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return "block";
  }
  if (parsed.origin === editorOrigin) {
    return "stay";
  }
  return EXTERNAL_PROTOCOLS.has(parsed.protocol) ? "open-externally" : "block";
}
