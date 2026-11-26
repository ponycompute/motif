import { decodeAseprite, decodePxo } from "@motif/codecs";
import { MotifError } from "@motif/core";
import { App } from "@motif/editor/app";
import { createDocumentClient } from "@motif/editor/document-client";
import {
  AGENT_NAMES,
  createEditorSockets,
  createSession,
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
          : `${PROJECT}/${agent === "claude" ? ".mcp.json" : agent === "cursor" ? ".cursor/mcp.json" : ".gemini/settings.json"}`,
      command: null,
      expected: "motif mcp",
    })),
    mcpCommand: "motif mcp",
    usesMotifCommand: false,
    motifCommand: null,
  }),
  connectAgent: async () => {
    throw new MotifError("invalid_argument", IN_BROWSER);
  },
  runExports: async () => {
    throw new MotifError("invalid_argument", IN_BROWSER);
  },
  revealProject: () => {},
  importFile: (name, bytes) => {
    const options = {
      id: crypto.randomUUID(),
      name: name.replace(/\.[^.]+$/, "") || "Imported",
    };
    const extension = name.toLowerCase().split(".").pop();
    if (extension === "aseprite" || extension === "ase") {
      return decodeAseprite(bytes, options);
    }
    if (extension === "pxo") {
      return decodePxo(bytes, options);
    }
    throw new MotifError(
      "invalid_argument",
      `Motif opens .aseprite, .ase and .pxo files; ${name} is none of those.`,
    );
  },
};

const session = createSession({ sprite: blankDemoSprite() });
const editors = createEditorSockets(session, context);
const client = createDocumentClient({
  createSocket: () => connectLocally(editors),
});

const tell = (message: FromDemo): void =>
  window.parent.postMessage(message, window.location.origin);
const agent = createDemoAgent(session, (status) =>
  tell({ source: "motif-demo", type: "status", status }),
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
