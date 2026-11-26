/**
 * Bundles the Electron main process into dist/main.mjs: one file with the daemon, the MCP
 * server and their dependencies inlined, so the packaged app ships no node_modules.
 */
import { readFile, rm } from "node:fs/promises";
import path from "node:path";

const desktopDirectory = path.resolve(import.meta.dir, "..");
const distDirectory = path.join(desktopDirectory, "dist");

// The agent config the app writes names the published CLI package, as the CLI's own build does.
const cliManifest = JSON.parse(
  await readFile(path.resolve(desktopDirectory, "../cli/package.json"), "utf8"),
) as { version: string; motif: { packageName: string } };

await rm(distDirectory, { recursive: true, force: true });
const result = await Bun.build({
  entrypoints: [path.join(desktopDirectory, "src/main.ts")],
  target: "node",
  format: "esm",
  outdir: distDirectory,
  naming: "main.mjs",
  external: ["electron"],
  define: {
    MOTIF_PACKAGE_NAME: JSON.stringify(cliManifest.motif.packageName),
    MOTIF_VERSION: JSON.stringify(cliManifest.version),
  },
});
if (!result.success) {
  for (const message of result.logs) {
    console.error(message);
  }
  process.exit(1);
}
console.log(
  `Bundled the main process into ${path.join(distDirectory, "main.mjs")}`,
);
