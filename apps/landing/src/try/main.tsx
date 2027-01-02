import { importFile } from "@motif/codecs";
import { MotifError } from "@motif/core";
import { App } from "@motif/editor/app";
import { createDocumentClient } from "@motif/editor/document-client";
import {
  AGENT_NAMES,
  createEditorSockets,
  createWorkspace,
  DEFAULT_SETTINGS,
  type EditorContext,
  mergeSettings,
  type Settings,
} from "@motif/session";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@motif/editor/styles.css";
import { blankDemoSprite, createDemoAgent } from "./demo-agent";
import { connectLocally } from "./local-connection";
import { type FromDemo, isToDemo } from "./messages";

/**
 * The real Motif editor, running on an in-page session instead of a daemon, for the
 * website. Anything that would touch the visitor's files says so instead.
 */
const IN_BROWSER =
  "This editor is running in your browser as a demo, so it cannot reach your project. Install Motif to do this in your own game.";
const PROJECT = "/your-game";

let settings: Settings = DEFAULT_SETTINGS;
const context: EditorContext = {
  version: "demo",
  projectDirectory: PROJECT,
  settings: {
    load: async () => settings,
    update: async (patch) => {
      settings = mergeSettings(settings, patch);
      return settings;
    },
  },
  agentStatus: async () => ({
    agents: AGENT_NAMES.map((agent) => ({
      agent,
      file:
        agent === "codex"
          ? "~/.codex/config.toml"
          : agent === "claude"
            ? "~/.claude.json"
            : `${PROJECT}/${agent === "cursor" ? ".cursor/mcp.json" : ".gemini/settings.json"}`,
      command: null,
      expected: "motif mcp",
      skills: "missing" as const,
    })),
    mcpCommand: "motif mcp",
    usesMotifCommand: false,
    motifCommand: null,
    canInstallCommand: false,
  }),
  connectAgent: async () => {
    throw new MotifError("invalid_argument", IN_BROWSER);
  },
  runExports: async () => {
    throw new MotifError("invalid_argument", IN_BROWSER);
  },
  exportSprite: async () => {
    throw new MotifError("invalid_argument", IN_BROWSER);
  },
  revealProject: () => {},
  importFile,
};

const workspace = createWorkspace({
  documents: [{ id: "D1", sprite: blankDemoSprite() }],
  blank: blankDemoSprite,
});
const { session } = workspace;
const editors = createEditorSockets(workspace, context);
const client = createDocumentClient({
  createSocket: () => connectLocally(editors),
});

const tell = (message: FromDemo): void =>
  window.parent.postMessage(message, window.location.origin);
const agent = createDemoAgent(
  session,
  (status) => tell({ source: "motif-demo", type: "status", status }),
  (call) => tell({ source: "motif-demo", type: "call", call }),
);
window.addEventListener("message", (event) => {
  if (event.origin === window.location.origin && isToDemo(event.data)) {
    agent.run(event.data.command);
  }
});

const root = document.getElementById("root");
if (!root) {
  throw new Error("try/index.html has no #root element.");
}
createRoot(root).render(
  <StrictMode>
    <App client={client} embedded />
  </StrictMode>,
);
tell({ source: "motif-demo", type: "ready" });
