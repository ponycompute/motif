import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app";
import { openBrowserSocket } from "./features/session/browser-socket";
import { createDocumentClient } from "./features/session/document-client";
import "./styles.css";

const token = new URLSearchParams(window.location.search).get("token") ?? "";
const socketUrl = `${window.location.protocol === "https:" ? "wss" : "ws"}://${window.location.host}/ws?token=${encodeURIComponent(token)}`;
const client = createDocumentClient({
  createSocket: () => openBrowserSocket(socketUrl),
});

const root = document.getElementById("root");
if (!root) {
  throw new Error("index.html has no #root element.");
}
createRoot(root).render(
  <StrictMode>
    <App client={client} />
  </StrictMode>,
);
