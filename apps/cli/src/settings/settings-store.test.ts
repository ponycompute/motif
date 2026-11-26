import { expect, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { DEFAULT_SETTINGS } from "@motif/session";
import { createSettingsStore, defaultSettingsFile } from "./settings-store";

test("defaultSettingsFile follows each platform's convention", () => {
  expect(defaultSettingsFile({}, "darwin", "/Users/me")).toBe(
    "/Users/me/Library/Application Support/Motif/settings.json",
  );
  expect(
    defaultSettingsFile({ XDG_CONFIG_HOME: "/cfg" }, "linux", "/home/me"),
  ).toBe("/cfg/motif/settings.json");
  expect(defaultSettingsFile({}, "linux", "/home/me")).toBe(
    "/home/me/.config/motif/settings.json",
  );
  expect(
    defaultSettingsFile({ MOTIF_SETTINGS_FILE: "/tmp/s.json" }, "darwin", "/x"),
  ).toBe("/tmp/s.json");
});

test("the store starts from defaults, merges updates and keeps them on disk", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "motif-settings-"));
  try {
    const file = path.join(directory, "nested", "settings.json");
    const store = createSettingsStore(file);
    expect(await store.load()).toEqual(DEFAULT_SETTINGS);
    await Promise.all([
      store.update({ onion: { enabled: true } }),
      store.update({ editor: { wheel: "pan" } }),
    ]);
    const saved = JSON.parse(await readFile(file, "utf8"));
    expect(saved.onion.enabled).toBe(true);
    expect(saved.editor.wheel).toBe("pan");
    expect(await createSettingsStore(file).load()).toEqual(saved);

    await writeFile(file, "{ broken");
    expect(await store.load()).toEqual(DEFAULT_SETTINGS);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
