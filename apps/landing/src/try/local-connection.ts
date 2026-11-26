import type { SocketLike } from "@motif/editor/document-client";
import type { EditorSocket, EditorSockets } from "@motif/session";

/**
 * Connects an editor to an in-page session as if over a WebSocket: what one side sends,
 * the other receives on the next microtask, in order.
 */
export function connectLocally(editors: EditorSockets): SocketLike {
  const handlers = new Map<string, (data?: unknown) => void>();
  const client: SocketLike = {
    onopen: null,
    onclose: null,
    onmessage: null,
    send: (data) => queueMicrotask(() => handlers.get("message")?.(data)),
  };
  const server: EditorSocket = {
    send: (data) => queueMicrotask(() => client.onmessage?.({ data })),
    on: (event, handler) => handlers.set(event, handler),
    close: () => {},
  };
  queueMicrotask(() => {
    client.onopen?.();
    editors.add(server);
  });
  return client;
}
