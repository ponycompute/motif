import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type {
  JSONRPCMessage,
  JSONRPCRequest,
} from "@modelcontextprotocol/sdk/types.js";
import type { DaemonInfo } from "../project/project-files";

export interface DaemonBridgeOptions {
  /** Finds the project's daemon, starting one if none is running. */
  connect(): Promise<DaemonInfo>;
  /** Delivers a message from the daemon to the agent. */
  deliver(message: JSONRPCMessage): void;
  log(message: string): void;
}

export interface DaemonBridge {
  /** Forwards a message from the agent to the daemon. */
  send(message: JSONRPCMessage): Promise<void>;
  close(): Promise<void>;
}

const RECONNECT_ID_PREFIX = "motif-reconnect-";

/**
 * Forwards an agent's MCP messages to the daemon. If the daemon goes away (the desktop app
 * quit, or someone ran `motif stop`), the next message finds or starts a daemon and replays
 * the agent's handshake there, so the agent carries on without noticing.
 */
export function createDaemonBridge(options: DaemonBridgeOptions): DaemonBridge {
  let http: StreamableHTTPClientTransport | null = null;
  let opening: Promise<StreamableHTTPClientTransport> | null = null;
  let initializeRequest: JSONRPCRequest | null = null;
  let initialized = false;
  let reconnects = 0;
  const pendingHandshakes = new Map<
    string,
    (message: JSONRPCMessage) => void
  >();

  const open = async (): Promise<StreamableHTTPClientTransport> => {
    const daemon = await options.connect();
    const transport = new StreamableHTTPClientTransport(
      new URL(`http://127.0.0.1:${daemon.port}/mcp`),
      {
        requestInit: { headers: { authorization: `Bearer ${daemon.token}` } },
      },
    );
    transport.onmessage = (message) => {
      if ("id" in message && typeof message.id === "string") {
        const handshake = pendingHandshakes.get(message.id);
        if (handshake) {
          pendingHandshakes.delete(message.id);
          handshake(message);
          return;
        }
      }
      // Later requests must carry the protocol version the daemon agreed to.
      if (
        "result" in message &&
        initializeRequest &&
        message.id === initializeRequest.id
      ) {
        const version = (message.result as { protocolVersion?: unknown })
          .protocolVersion;
        if (typeof version === "string") {
          transport.setProtocolVersion(version);
        }
      }
      options.deliver(message);
    };
    transport.onerror = (error) =>
      options.log(`Daemon connection error: ${error.message}`);
    await transport.start();
    return transport;
  };

  /** Starts a fresh MCP session with a (possibly new) daemon, replaying the agent's handshake. */
  const reopen = async (): Promise<StreamableHTTPClientTransport> => {
    const stale = http;
    http = null;
    await stale?.close().catch(() => {});
    const transport = await open();
    if (initializeRequest) {
      const id = `${RECONNECT_ID_PREFIX}${++reconnects}`;
      const answered = new Promise<JSONRPCMessage>((resolve) =>
        pendingHandshakes.set(id, resolve),
      );
      await transport.send({ ...initializeRequest, id });
      const reply = await answered;
      if ("error" in reply) {
        throw new Error(
          `The new daemon refused the handshake: ${reply.error.message}`,
        );
      }
      const version = (reply as { result: { protocolVersion?: unknown } })
        .result.protocolVersion;
      if (typeof version === "string") {
        transport.setProtocolVersion(version);
      }
      if (initialized) {
        await transport.send({
          jsonrpc: "2.0",
          method: "notifications/initialized",
        });
      }
    }
    options.log("Reconnected to the Motif daemon.");
    return transport;
  };

  /** One transport at a time, however many messages arrive while it is being set up. */
  const current = (fresh: boolean): Promise<StreamableHTTPClientTransport> => {
    if (http && !fresh) {
      return Promise.resolve(http);
    }
    opening ??= (fresh ? reopen() : open())
      .then((transport) => {
        http = transport;
        return transport;
      })
      .finally(() => {
        opening = null;
      });
    return opening;
  };

  return {
    async send(message) {
      if ("method" in message) {
        if (message.method === "initialize" && "id" in message) {
          initializeRequest = message as JSONRPCRequest;
        } else if (message.method === "notifications/initialized") {
          initialized = true;
        }
      }
      const isHandshake =
        "method" in message && message.method === "initialize";
      try {
        await (await current(false)).send(message);
      } catch (error) {
        if (isHandshake) {
          throw error;
        }
        options.log(`Lost the Motif daemon (${String(error)}); reconnecting.`);
        const used = http;
        await (await current(used !== null)).send(message);
      }
    },
    async close() {
      await http?.terminateSession().catch(() => {});
      await http?.close();
      http = null;
    },
  };
}
