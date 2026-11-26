import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { createServer, type IncomingMessage, type Server } from "node:http";
import { fileURLToPath } from "node:url";
import { createSprite, deserializeSprite, type Sprite } from "@motif/core";
import { createSession } from "@motif/session";
import { WebSocketServer } from "ws";
import { createProjectFileAccess } from "../project/project-file-access";
import { createProjectFiles } from "../project/project-files";
import { startAutosave } from "./autosave";
import { createEditorSockets } from "./editor-socket";
import { createMcpEndpoint } from "./mcp-endpoint";
import { serveStatic } from "./static-files";

export const DEFAULT_PORT = 4747;

const DEFAULT_PALETTE = [
  "#000000",
  "#ffffff",
  "#8b8b8b",
  "#4a4a4a",
  "#e03c32",
  "#f28c28",
  "#f6d743",
  "#6abe30",
  "#2f7d32",
  "#3fa7d6",
  "#2c4fa3",
  "#7b3fa0",
  "#e37bb5",
  "#8a5a2b",
  "#f0c9a0",
];

export interface ServeOptions {
  projectDirectory: string;
  /** Preferred port. If it is taken, a free one is used instead. */
  port?: number;
  editorDirectory?: string;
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

  const saved = await files.loadDocument();
  const session = createSession({
    sprite: saved ? deserializeSprite(saved) : defaultSprite(),
  });
  const saveNow = startAutosave(session, files, (error) =>
    log(`Autosave failed: ${String(error)}`),
  );

  const token = randomBytes(24).toString("base64url");
  const sockets = createEditorSockets(session);
  const webSockets = new WebSocketServer({ noServer: true });
  let port = 0;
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
  mcp = createMcpEndpoint(
    session,
    editorUrl,
    createProjectFileAccess(options.projectDirectory),
  );
  await files.writeDaemon({ pid: process.pid, port, token });

  return {
    port,
    token,
    editorUrl,
    activeAgents: () => mcp?.activeAgents(AGENT_IDLE_MS) ?? 0,
    async close() {
      await saveNow();
      sockets.closeAll();
      await mcp?.closeAll();
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}
