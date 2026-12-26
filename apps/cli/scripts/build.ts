/**
 * Builds the publishable npm package in apps/cli/dist: one Node bundle with no dependencies,
 * the built editor beside it, and a package.json, README and LICENSE for npm.
 * Run after the editor is built (the root `bun run build` does both). The version is the
 * desktop app's: both are released together, under one tag.
 */
import { chmod, cp, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";

const cliDirectory = path.resolve(import.meta.dir, "..");
const distDirectory = path.join(cliDirectory, "dist");
const editorBuild = path.resolve(cliDirectory, "../editor/dist");

const manifest = JSON.parse(
  await readFile(path.join(cliDirectory, "package.json"), "utf8"),
) as { motif: { packageName: string } };
const packageName = manifest.motif.packageName;
const { version } = JSON.parse(
  await readFile(path.resolve(cliDirectory, "../desktop/package.json"), "utf8"),
) as { version: string };

await rm(distDirectory, { recursive: true, force: true });
const result = await Bun.build({
  entrypoints: [path.join(cliDirectory, "src/main.ts")],
  target: "node",
  outdir: distDirectory,
  naming: "main.js",
  banner: "#!/usr/bin/env node",
  define: {
    MOTIF_PACKAGE_NAME: JSON.stringify(packageName),
    MOTIF_VERSION: JSON.stringify(version),
  },
});
if (!result.success) {
  for (const message of result.logs) {
    console.error(message);
  }
  process.exit(1);
}
await chmod(path.join(distDirectory, "main.js"), 0o755);

try {
  await cp(editorBuild, path.join(distDirectory, "editor"), {
    recursive: true,
  });
} catch {
  console.error(
    `No editor build at ${editorBuild}. Run "bun run build:editor" first.`,
  );
  process.exit(1);
}

await writeFile(
  path.join(distDirectory, "package.json"),
  `${JSON.stringify(
    {
      name: packageName,
      version,
      description:
        "Pixel-art and sprite-animation editor for you and your coding agent, over MCP.",
      type: "module",
      bin: { motif: "main.js" },
      files: ["main.js", "editor"],
      engines: { node: ">=20" },
      keywords: [
        "pixel-art",
        "sprite",
        "animation",
        "mcp",
        "gamedev",
        "aseprite",
      ],
      homepage: "https://motif.dievas.ai",
      // npm's trusted publishing refuses a package whose repository is not the one publishing it.
      repository: {
        type: "git",
        url: "git+https://github.com/ponycompute/motif.git",
        directory: "apps/cli",
      },
      bugs: "https://github.com/ponycompute/motif/issues",
      license: "MIT",
    },
    null,
    2,
  )}\n`,
);
await cp(
  path.resolve(cliDirectory, "../../LICENSE"),
  path.join(distDirectory, "LICENSE"),
);
const readme = await readFile(path.join(cliDirectory, "README.md"), "utf8");
await writeFile(
  path.join(distDirectory, "README.md"),
  readme.replaceAll("motif-cli", packageName),
);
console.log(`Built ${packageName}@${version} in ${distDirectory}`);
