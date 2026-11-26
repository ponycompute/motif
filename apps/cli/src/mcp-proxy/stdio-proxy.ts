import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import type { JSONRPCMessage } from "@modelcontextprotocol/sdk/types.js";
import type { DaemonInfo } from "../project/project-files";

/**
 * Bridges an agent's stdio MCP connection to the daemon's HTTP MCP endpoint, message for
 * message. The agent talks to the one shared document rather than to a private copy.
 */
export async function runStdioProxy(
  daemon: DaemonInfo,
  log: (message: string) => void,
): Promise<void> {
  const stdio = new StdioServerTransport();
  const http = new StreamableHTTPClientTransport(
    new URL(`http://127.0.0.1:${daemon.port}/mcp`),
    { requestInit: { headers: { authorization: `Bearer ${daemon.token}` } } },
  );
  let initializeId: string | number | undefined;

  stdio.onmessage = (message: JSONRPCMessage) => {
    const isRequest = "method" in message && "id" in message;
    if (isRequest && message.method === "initialize") {
      initializeId = message.id;
    }
    http.send(message).catch((error: unknown) => {
      log(`Could not reach the Motif daemon: ${String(error)}`);
      if (isRequest) {
        // Answer on the daemon's behalf so the agent gets an error instead of waiting forever.
        void stdio.send({
          jsonrpc: "2.0",
          id: message.id,
          error: {
            code: -32000,
            message: `The Motif daemon is not reachable (${String(error)}). Restart this MCP server to reconnect.`,
          },
        });
      }
    });
  };
  http.onmessage = (message: JSONRPCMessage) => {
    // Later requests must carry the protocol version the daemon agreed to.
    if ("result" in message && message.id === initializeId) {
      const version = (message.result as { protocolVersion?: unknown })
        .protocolVersion;
      if (typeof version === "string") {
        http.setProtocolVersion(version);
      }
    }
    stdio
      .send(message)
      .catch((error: unknown) =>
        log(`Could not write to stdout: ${String(error)}`),
      );
  };
  http.onerror = (error) => log(`Daemon connection error: ${error.message}`);

  const closed = new Promise<void>((resolve) => {
    stdio.onclose = () => resolve();
  });
  await http.start();
  await stdio.start();
  await closed;
  await http.terminateSession().catch(() => {});
  await http.close();
}
