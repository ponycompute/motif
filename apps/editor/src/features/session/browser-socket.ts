import type { SocketLike } from "./document-client";

/** Adapts a browser WebSocket to the small interface the document client needs. */
export function openBrowserSocket(url: string): SocketLike {
  const webSocket = new WebSocket(url);
  const socket: SocketLike = {
    onopen: null,
    onclose: null,
    onmessage: null,
    send: (data) => webSocket.send(data),
  };
  webSocket.onopen = () => socket.onopen?.();
  webSocket.onclose = () => socket.onclose?.();
  webSocket.onmessage = (event) => socket.onmessage?.(event);
  return socket;
}
