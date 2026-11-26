import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { JSONRPCMessage } from "@modelcontextprotocol/sdk/types.js";
import { type RunningServer, serve } from "../serve/serve";
import { createDaemonBridge } from "./daemon-bridge";

test("an agent keeps working when its daemon is replaced", async () => {
  const project = await mkdtemp(path.join(tmpdir(), "motif-bridge-"));
  let server: RunningServer = await serve({
    projectDirectory: project,
    port: 0,
  });
  const replies = new Map<string | number, JSONRPCMessage>();
  const waiters = new Map<string | number, () => void>();
  const bridge = createDaemonBridge({
    connect: async () => ({
      pid: process.pid,
      port: server.port,
      token: server.token,
    }),
    deliver: (message) => {
      if ("id" in message && message.id !== undefined) {
        replies.set(message.id, message);
        waiters.get(message.id)?.();
      }
    },
    log: () => {},
  });
  let nextId = 0;
  const request = async (
    method: string,
    params: Record<string, unknown> = {},
  ) => {
    const id = ++nextId;
    const answered = new Promise<void>((resolve) => waiters.set(id, resolve));
    await bridge.send({ jsonrpc: "2.0", id, method, params });
    await answered;
    return replies.get(id) as {
      result?: { content?: { text?: string }[] };
      error?: unknown;
    };
  };
  try {
    const init = await request("initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "test", version: "0" },
    });
    expect(init.error).toBeUndefined();
    await bridge.send({ jsonrpc: "2.0", method: "notifications/initialized" });
    await request("tools/call", {
      name: "new_sprite",
      arguments: { name: "kept", width: 4, height: 4, palette: ["#ff0000"] },
    });
    expect(server.activeAgents()).toBe(1);

    // The daemon goes away and another takes over the project, on a new port with a new token.
    await server.close();
    server = await serve({ projectDirectory: project, port: 0 });

    const after = await request("tools/call", {
      name: "get_document",
      arguments: {},
    });
    expect(after.error).toBeUndefined();
    // The document survived through the autosave, and the agent never saw the switch.
    expect(after.result?.content?.[0]?.text).toContain('Sprite "kept": 4x4');
  } finally {
    await bridge.close();
    await server.close();
    await rm(project, { recursive: true, force: true });
  }
});
