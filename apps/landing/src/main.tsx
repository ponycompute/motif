import { StrictMode } from "react";
import { createRoot, hydrateRoot } from "react-dom/client";
import { App } from "./app";
import "./styles.css";

const root = document.getElementById("root");
if (!root) {
  throw new Error("index.html has no #root element.");
}
const page = (
  <StrictMode>
    <App />
  </StrictMode>
);
// The built page already has its content (scripts/prerender.ts); the dev server's is empty.
if (root.hasChildNodes()) {
  hydrateRoot(root, page);
} else {
  createRoot(root).render(page);
}
