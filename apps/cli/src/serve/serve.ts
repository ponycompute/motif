import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { createServer, type IncomingMessage, type Server } from "node:http";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { importFile } from "@motif/codecs";
import {
  createSprite,
  DEFAULT_PALETTE,
  deserializeSprite,
  type Sprite,
} from "@motif/core";
import { createWorkspace } from "@motif/session";
import { WebSocketServer } from "ws";
import { createChatHost } from "../chat/chat-host";
import { createAgentLauncher } from "../chat/launch-agent";
import {
  type CommandInstaller,
  ensureMotifCommand,
} from "../install/ensure-command";
import { findMotifCommand } from "../install/find-motif-command";
import {
  AGENTS,
  agentConfigFile,
  commandLine,
  configuredCommand,
  entryCommand,
  entryFor,
  INSTALLED_LAUNCHER,
  installAgent,
  installedSkills,
  type Launcher,
  launcherFor,
} from "../install/install-agent";
import { PACKAGE_NAME, VERSION } from "../install/package-name";
import { createProjectFileAccess } from "../project/project-file-access";
import { createProjectFiles } from "../project/project-files";
import { writeExport, writeExports } from "../project/run-exports";
import {
  createSettingsStore,
  defaultSettingsFile,
} from "../settings/settings-store";
import { startAutosave } from "./autosave";
import { createEditorSockets } from "./editor-socket";
import { createMcpEndpoint } from "./mcp-endpoint";
import { revealInFileManager } from "./reveal";
import { serveStatic } from "./static-files";

export const DEFAULT_PORT = 4747;

export interface ServeOptions {
  projectDirectory: string;
  /** Preferred port. If it is taken, a free one is used instead. */
  port?: number;
  editorDirectory?: string;
  /** The user's settings file. Defaults to the platform's usual place for it. */
  settingsFile?: string;
  /** How agent configs written from the editor start Motif. Defaults to how this process was started. */
  launcher?: Launcher;
  /** Puts the `motif` command on the user's PATH, where this process brings one with it. */
  installCommand?: CommandInstaller;
  log?: (message: string) => void;
}

/** How recently an agent must have called Motif to count as still working with it. */
export const AGENT_IDLE_MS = 30 * 60 * 1000;

export interface RunningServer {
  port: number;
  token: string;
  editorUrl: string;
  /** Agents connected over MCP that have been active in the last `AGENT_IDLE_MS`. */
  activeAgents(): number;
  close(): Promise<void>;
}

/**
 * The built editor: beside the bundle in the published package, or in the editor app's own
 * build output when running from the repository.
 */
function findEditorDirectory(): string {
  const candidates = [
    "./editor",
    // In the desktop app, the editor is beside the CLI's folder.
    "../editor",
    "../../editor/dist",
    "../../../editor/dist",
  ].map((relative) => fileURLToPath(new URL(relative, import.meta.url)));
  return (
    candidates.find((directory) => existsSync(`${directory}/index.html`)) ??
    candidates[0]
  );
}

function defaultSprite(): Sprite {
  return createSprite({
    id: crypto.randomUUID(),
    name: "Untitled",
    width: 32,
    height: 32,
    palette: DEFAULT_PALETTE,
  });
}

function listen(server: Server, port: number): Promise<number> {
  return new Promise((resolve, reject) => {
    const onError = (error: NodeJS.ErrnoException): void => {
      if (error.code === "EADDRINUSE" && port !== 0) {
        // Another project's daemon probably has the preferred port; any free one will do.
        listen(server, 0).then(resolve, reject);
      } else {
        reject(error);
      }
    };
    server.once("error", onError);
    server.listen(port, "127.0.0.1", () => {
      server.off("error", onError);
      const address = server.address();
      resolve(typeof address === "object" && address ? address.port : port);
    });
  });
}

/** Starts the project's daemon: the document, the editor, and the MCP endpoint agents use. */
export async function serve(options: ServeOptions): Promise<RunningServer> {
  const log = options.log ?? (() => {});
  const files = createProjectFiles(options.projectDirectory);
  const editorDirectory = options.editorDirectory ?? findEditorDirectory();

  const saved = await files.loadWorkspace();
  const workspace = createWorkspace({
    documents: saved.documents.map(({ id, document }) => ({
      id,
      sprite: deserializeSprite(document),
    })),
    active: saved.active ?? undefined,
    blank: defaultSprite,
  });
  const { session } = workspace;
  const saveNow = startAutosave(workspace, files, (error) =>
    log(`Autosave failed: ${String(error)}`),
  );

  const projectDirectory = path.resolve(options.projectDirectory);
  const fileAccess = createProjectFileAccess(projectDirectory);
  const launcher =
    options.launcher ??
    launcherFor({
      scriptPath: process.argv[1] ?? "",
      env: process.env,
      packageName: PACKAGE_NAME,
    });
  const locations = {
    projectDirectory,
    homeDirectory: homedir(),
    codexHome: process.env.CODEX_HOME ?? path.join(homedir(), ".codex"),
  };
  const { installCommand } = options;
  const usesMotifCommand = launcher.command === INSTALLED_LAUNCHER.command;
  const settings = createSettingsStore(
    options.settingsFile ?? defaultSettingsFile(),
  );
  let port = 0;
  const token = randomBytes(24).toString("base64url");
  const chat = createChatHost({
    projectDirectory,
    version: VERSION,
    launch: createAgentLauncher({
      projectDirectory,
      claudeSubscription: async () =>
        (await settings.load()).agents.claudeSubscription,
      log,
    }),
    // The agent edits this daemon's document, over HTTP when it can, else through the
    // stdio command that finds this daemon by the project folder.
    mcpServers: (http) => [
      http
        ? {
            type: "http",
            name: "motif",
            url: `http://127.0.0.1:${port}/mcp`,
            headers: [{ name: "Authorization", value: `Bearer ${token}` }],
          }
        : {
            name: "motif",
            command: launcher.command,
            args: [...launcher.args, "mcp", "--project", projectDirectory],
            env: [],
          },
    ],
    log,
  });
  const sockets = createEditorSockets(workspace, {
    version: VERSION,
    projectDirectory,
    settings,
    chat,
    agentStatus: async () => ({
      agents: await Promise.all(
        AGENTS.map(async (agent) => ({
          agent,
          file: agentConfigFile(agent, locations),
          command: await configuredCommand(agent, locations),
          expected: entryCommand(entryFor(agent, launcher)),
          skills: await installedSkills(agent, { ...locations, launcher }),
        })),
      ),
      mcpCommand: commandLine(launcher, "mcp"),
      usesMotifCommand,
      motifCommand: usesMotifCommand ? await findMotifCommand() : null,
      canInstallCommand: installCommand !== undefined,
    }),
    connectAgent: async (agent, onStep) => {
      // First, so that cancelling its password prompt leaves nothing half set up.
      const command =
        installCommand && (await ensureMotifCommand(installCommand, onStep));
      const result = await installAgent(agent, {
        ...locations,
        launcher,
        onStep,
      });
      return command
        ? { ...result, changed: [command, ...result.changed] }
        : result;
    },
    installCommand:
      installCommand &&
      ((onStep) => ensureMotifCommand(installCommand, onStep)),
    runExports: () => {
      const sprite = session.getSprite();
      return writeExports(sprite, sprite.exportTargets, fileAccess);
    },
    exportSprite: (sprite, target, replace) =>
      writeExport(sprite, target, fileAccess, replace),
    revealProject: () => revealInFileManager(projectDirectory),
    importFile,
  });
  const webSockets = new WebSocketServer({ noServer: true });
  let editorUrl = "";
  let mcp: ReturnType<typeof createMcpEndpoint> | null = null;

  // Only requests addressed to this machine by its loopback name are served, which stops a
  // web page from reaching the daemon through DNS rebinding.
  const isLocalHost = (request: IncomingMessage): boolean =>
    request.headers.host === `127.0.0.1:${port}` ||
    request.headers.host === `localhost:${port}`;
  const isLocalOrigin = (request: IncomingMessage): boolean => {
    const origin = request.headers.origin;
    return (
      origin === undefined ||
      origin === `http://127.0.0.1:${port}` ||
      origin === `http://localhost:${port}`
    );
  };

  const server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    const run = async (): Promise<void> => {
      if (!isLocalHost(request)) {
        response.writeHead(403).end("Forbidden");
        return;
      }
      if (url.pathname === "/health") {
        response.writeHead(200, { "content-type": "application/json" });
        response.end(JSON.stringify({ name: "motif", pid: process.pid }));
        return;
      }
      if (url.pathname === "/mcp") {
        if (
          !isLocalOrigin(request) ||
          request.headers.authorization !== `Bearer ${token}`
        ) {
          response.writeHead(401).end("Unauthorized");
          return;
        }
        await mcp?.handle(request, response);
        return;
      }
      if (request.method !== "GET" && request.method !== "HEAD") {
        response.writeHead(405).end("Method not allowed");
        return;
      }
      await serveStatic(editorDirectory, url.pathname, response);
    };
    run().catch((error) => {
      log(`Request failed: ${String(error)}`);
      if (!response.headersSent) {
        response.writeHead(500);
      }
      response.end();
    });
  });

  server.on("upgrade", (request, socket, head) => {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    const allowed =
      url.pathname === "/ws" &&
      isLocalHost(request) &&
      isLocalOrigin(request) &&
      url.searchParams.get("token") === token;
    if (!allowed) {
      socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
      socket.destroy();
      return;
    }
    webSockets.handleUpgrade(request, socket, head, (webSocket) =>
      sockets.add(webSocket),
    );
  });

  port = await listen(server, options.port ?? DEFAULT_PORT);
  editorUrl = `http://127.0.0.1:${port}/?token=${token}`;
  mcp = createMcpEndpoint(workspace, editorUrl, fileAccess);
  await files.writeDaemon({ pid: process.pid, port, token });

  return {
    port,
    token,
    editorUrl,
    activeAgents: () => mcp?.activeAgents(AGENT_IDLE_MS) ?? 0,
    async close() {
      await chat.close();
      await saveNow();
      sockets.closeAll();
      await mcp?.closeAll();
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}
