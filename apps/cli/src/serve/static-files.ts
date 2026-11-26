import { readFile } from "node:fs/promises";
import type { ServerResponse } from "node:http";
import path from "node:path";

const CONTENT_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};

const NOT_BUILT = `<!doctype html><meta charset="utf-8"><title>Motif</title>
<body style="font:16px system-ui;margin:3rem;max-width:40rem">
<h1>The editor has not been built</h1>
<p>The Motif server is running and agents can use it, but there is no editor to show here.
Run <code>bun run build</code> in the Motif repository, then reload this page.</p>`;

/** Serves the built editor. Unknown paths get index.html, as a single-page app expects. */
export async function serveStatic(
  directory: string,
  pathname: string,
  response: ServerResponse,
): Promise<void> {
  const relative =
    pathname === "/" ? "index.html" : decodeURIComponent(pathname.slice(1));
  const resolved = path.resolve(directory, relative);
  const isInside = resolved.startsWith(directory + path.sep);
  const candidates = isInside
    ? [resolved, path.join(directory, "index.html")]
    : [path.join(directory, "index.html")];
  for (const file of candidates) {
    try {
      const body = await readFile(file);
      response.writeHead(200, {
        "content-type":
          CONTENT_TYPES[path.extname(file)] ?? "application/octet-stream",
        "cache-control": "no-cache",
      });
      response.end(body);
      return;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== "ENOENT" && code !== "EISDIR") {
        throw error;
      }
    }
  }
  response.writeHead(503, { "content-type": "text/html; charset=utf-8" });
  response.end(NOT_BUILT);
}
