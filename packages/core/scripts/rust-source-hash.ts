import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

/** SHA-256 over the files that decide what packages/core/rust compiles to. */
export async function rustSourceHash(rustDirectory: string): Promise<string> {
  const sources = (await readdir(path.join(rustDirectory, "src")))
    .filter((name) => name.endsWith(".rs"))
    .sort()
    .map((name) => `src/${name}`);
  const files = ["Cargo.toml", "Cargo.lock", ".cargo/config.toml", ...sources];
  const hash = createHash("sha256");
  for (const file of files) {
    // Line endings normalised, so a Windows checkout hashes the same.
    const text = (
      await readFile(path.join(rustDirectory, file), "utf8")
    ).replaceAll("\r\n", "\n");
    hash.update(`${file}\0${text}\0`);
  }
  return hash.digest("hex");
}
