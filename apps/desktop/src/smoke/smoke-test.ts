import type { WebContents } from "electron";
import type { ProjectWindows } from "../projects/project-windows";

const EDITOR_TIMEOUT_MS = 20_000;
const POLL_INTERVAL_MS = 100;

export interface SmokeReport {
  ok: true;
  editorUrl: string;
  owned: boolean;
  /** The window title, which names the project. */
  title: string;
  documentTitle: string;
  /** What the editor shows for the document, e.g. "Untitled". */
  sprite: string;
}

interface EditorProbe {
  documentTitle: string;
  connected: boolean;
  sprite: string;
}

// Connected and showing a sprite means the page loaded, its WebSocket passed the daemon's
// token and origin checks, and the document arrived. The name is in the selected document tab,
// or in .sprite-name when the daemon has no tabs.
const PROBE = `({
  documentTitle: document.title,
  connected: document.querySelector(".app")?.getAttribute("data-connection") === "open",
  sprite: document.querySelector(".document-tab.active .document-tab-name, .sprite-name")?.textContent ?? "",
})`;

async function waitForEditor(contents: WebContents): Promise<EditorProbe> {
  const deadline = Date.now() + EDITOR_TIMEOUT_MS;
  let probe: EditorProbe | null = null;
  while (Date.now() < deadline) {
    probe = (await contents.executeJavaScript(PROBE)) as EditorProbe;
    if (probe.connected && probe.sprite !== "") {
      return probe;
    }
    await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
  }
  throw new Error(
    `The editor loaded but did not connect to the daemon within ${EDITOR_TIMEOUT_MS / 1000} s (last seen: ${JSON.stringify(probe)}).`,
  );
}

/** Opens the project in a hidden window and checks the editor really works there. */
export async function runSmokeTest(
  projects: ProjectWindows,
  projectDirectory: string,
): Promise<SmokeReport> {
  // open() resolves once the page has finished loading.
  const { window, connection } = await projects.open(projectDirectory);
  const probe = await waitForEditor(window.webContents);
  return {
    ok: true,
    editorUrl: connection.editorUrl,
    owned: connection.owned,
    title: window.getTitle(),
    documentTitle: probe.documentTitle,
    sprite: probe.sprite,
  };
}
