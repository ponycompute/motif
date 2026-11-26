import { randomUUID } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { isInitializeRequest } from "@modelcontextprotocol/sdk/types.js";
import { createMotifMcpServer, type ProjectFileAccess } from "@motif/mcp";
import type { Session } from "@motif/session";
import { VERSION } from "../install/package-name";

const MAX_BODY_BYTES = 8 * 1024 * 1024;

async function readJsonBody(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY_BYTES) {
      throw new RangeError("Request body is too large.");
    }
    chunks.push(chunk as Buffer);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

function rpcError(
  response: ServerResponse,
  status: number,
  message: string,
): void {
  response.writeHead(status, { "content-type": "application/json" });
  response.end(
    JSON.stringify({
      jsonrpc: "2.0",
      error: { code: -32000, message },
      id: null,
    }),
  );
}

export interface McpEndpoint {
  handle(request: IncomingMessage, response: ServerResponse): Promise<void>;
  closeAll(): Promise<void>;
}

/**
 * Streamable HTTP MCP endpoint. Each connected agent gets its own MCP session, and with it
 * its own identity in the document's history.
 */
export function createMcpEndpoint(
  session: Session,
  editorUrl: string,
  files: ProjectFileAccess,
): McpEndpoint {
  const transports = new Map<string, StreamableHTTPServerTransport>();

  const open = async (): Promise<StreamableHTTPServerTransport> => {
    const sessionId = randomUUID();
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: () => sessionId,
      onsessioninitialized: (id) => {
        transports.set(id, transport);
      },
    });
    transport.onclose = () => {
      transports.delete(sessionId);
    };
    const server = createMotifMcpServer({
      session,
      editorUrl,
      files,
      version: VERSION,
      actor: () => ({
        kind: "agent",
        id: `agent:${sessionId.slice(0, 8)}`,
        name: server.server.getClientVersion()?.name ?? "Agent",
      }),
    });
    await server.connect(transport);
    return transport;
  };

  return {
    async handle(request, response) {
      const header = request.headers["mcp-session-id"];
      const sessionId = Array.isArray(header) ? header[0] : header;
      let body: unknown;
      if (request.method === "POST") {
        try {
          body = await readJsonBody(request);
        } catch {
          rpcError(response, 400, "The request body is not valid JSON.");
          return;
        }
      }
      let transport = sessionId ? transports.get(sessionId) : undefined;
      if (!transport) {
        if (sessionId) {
          // 404 tells a client its session is gone (the daemon restarted) and to start over.
          rpcError(
            response,
            404,
            "Unknown MCP session. Reconnect to start a new one.",
          );
          return;
        }
        if (request.method !== "POST" || !isInitializeRequest(body)) {
          rpcError(response, 400, "Send an initialize request first.");
          return;
        }
        transport = await open();
      }
      await transport.handleRequest(request, response, body);
    },
    async closeAll() {
      await Promise.all(
        [...transports.values()].map((transport) => transport.close()),
      );
    },
  };
}
