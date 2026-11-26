import type { Readable, Writable } from "node:stream";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import type { JSONRPCMessage } from "@modelcontextprotocol/sdk/types.js";
import type { DaemonInfo } from "../project/project-files";
import { createDaemonBridge } from "./daemon-bridge";

/**
 * Bridges an agent's stdio MCP connection to the daemon's HTTP MCP endpoint, message for
 * message. The agent talks to the one shared document rather than to a private copy.
 */
export async function runStdioProxy(
  connect: () => Promise<DaemonInfo>,
  log: (message: string) => void,
  streams: { input: Readable; output: Writable } = {
    input: process.stdin,
    output: process.stdout,
  },
): Promise<void> {
  const stdio = new StdioServerTransport(streams.input, streams.output);
  const bridge = createDaemonBridge({
    connect,
    log,
    deliver: (message) => {
      stdio
        .send(message)
        .catch((error: unknown) =>
          log(`Could not write to stdout: ${String(error)}`),
        );
    },
  });

  stdio.onmessage = (message: JSONRPCMessage) => {
    bridge.send(message).catch((error: unknown) => {
      log(`Could not reach the Motif daemon: ${String(error)}`);
      if ("method" in message && "id" in message) {
        // Answer on the daemon's behalf so the agent gets an error instead of waiting forever.
        void stdio.send({
          jsonrpc: "2.0",
          id: message.id,
          error: {
            code: -32000,
            message: `The Motif daemon is not reachable (${String(error)}). Run "motif serve" in the project to see why.`,
          },
        });
      }
    });
  };

  const closed = new Promise<void>((resolve) => {
    stdio.onclose = () => resolve();
  });
  // The SDK transport does not notice the agent closing its end. Without this, the open
  // connection to the daemon keeps the process alive after the agent has gone. Listening
  // starts before the transport does, so an end that comes at once is not missed.
  const stop = (): void => void stdio.close();
  streams.input.once("end", stop);
  streams.input.once("close", stop);
  await stdio.start();
  await closed;
  await bridge.close();
}
