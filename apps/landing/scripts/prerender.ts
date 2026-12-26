import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "vite";

/**
 * Puts the page's content in the built index.html, so search engines and link previews
 * can read it without running the page's script. Run after `vite build`.
 */
const root = resolve(import.meta.dirname, "..");
const page = join(root, "dist/index.html");

const replaceOnce = (html: string, from: string, to: string): string => {
  if (html.split(from).length !== 2) {
    throw new Error(`dist/index.html should contain ${from} exactly once.`);
  }
  return html.replace(from, () => to);
};

// Built by Vite rather than imported directly, so images get the same URLs as in the page's script.
const out = await mkdtemp(join(root, "node_modules/.prerender-"));
try {
  await build({
    root,
    logLevel: "warn",
    build: {
      ssr: true,
      outDir: out,
      copyPublicDir: false,
      rollupOptions: {
        input: join(root, "src/prerender.tsx"),
        output: { entryFileNames: "prerender.mjs" },
      },
    },
  });
  const { renderPage, structuredData } = (await import(
    pathToFileURL(join(out, "prerender.mjs")).href
  )) as typeof import("../src/prerender");

  let html = await readFile(page, "utf8");
  html = replaceOnce(
    html,
    '<div id="root"></div>',
    `<div id="root">${renderPage()}</div>`,
  );
  html = replaceOnce(
    html,
    "</head>",
    `<script type="application/ld+json">${structuredData()}</script>\n  </head>`,
  );
  await writeFile(page, html);
  console.log(`Prerendered dist/index.html (${html.length} characters)`);
} finally {
  await rm(out, { recursive: true, force: true });
}
