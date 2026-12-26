/**
 * Bundles the Electron main process into dist/main.mjs: one file with the daemon, the MCP
 * server and their dependencies inlined, so the packaged app ships no node_modules. The CLI
 * goes into dist-cli/main.mjs the same way, for the motif command the app installs.
 */
import { readFile, rm } from "node:fs/promises";
import path from "node:path";

const desktopDirectory = path.resolve(import.meta.dir, "..");

// The agent config the app writes names the published CLI package, as the CLI's own build does.
const cliManifest = JSON.parse(
  await readFile(path.resolve(desktopDirectory, "../cli/package.json"), "utf8"),
) as { motif: { packageName: string } };
const { version } = JSON.parse(
  await readFile(path.join(desktopDirectory, "package.json"), "utf8"),
) as { version: string };

async function bundle(entrypoint: string, outdir: string): Promise<void> {
  await rm(outdir, { recursive: true, force: true });
  const result = await Bun.build({
    entrypoints: [entrypoint],
    target: "node",
    format: "esm",
    outdir,
    naming: "main.mjs",
    external: ["electron"],
    define: {
      MOTIF_PACKAGE_NAME: JSON.stringify(cliManifest.motif.packageName),
      MOTIF_VERSION: JSON.stringify(version),
    },
  });
  if (!result.success) {
    for (const message of result.logs) {
      console.error(message);
    }
    process.exit(1);
  }
  console.log(`Bundled ${path.join(outdir, "main.mjs")}`);
}

await bundle(
  path.join(desktopDirectory, "src/main.ts"),
  path.join(desktopDirectory, "dist"),
);
await bundle(
  path.resolve(desktopDirectory, "../cli/src/main.ts"),
  path.join(desktopDirectory, "dist-cli"),
);
