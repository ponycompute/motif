import { expect, test } from "bun:test";
import {
  DEFAULT_SETTINGS,
  mergeSettings,
  readSettings,
  settingsPatchSchema,
} from "./settings";

test("readSettings fills in defaults and keeps every valid field", () => {
  expect(readSettings(undefined)).toEqual(DEFAULT_SETTINGS);
  const read = readSettings({
    editor: { showGrid: false, gridColor: "not a colour", extra: 1 },
    onion: { before: 9, after: 2 },
    defaults: "nonsense",
    unknown: true,
  });
  expect(read.editor.showGrid).toBe(false);
  expect(read.editor.gridColor).toBe(DEFAULT_SETTINGS.editor.gridColor);
  expect(read.onion.before).toBe(DEFAULT_SETTINGS.onion.before);
  expect(read.onion.after).toBe(2);
  expect(read.defaults).toEqual(DEFAULT_SETTINGS.defaults);
  expect(Object.keys(read)).toEqual(["editor", "onion", "defaults", "agents"]);
  expect("extra" in read.editor).toBe(false);
});

test("a patch changes only what it names", () => {
  const patch = settingsPatchSchema.parse({ onion: { enabled: true } });
  const merged = mergeSettings(DEFAULT_SETTINGS, patch);
  expect(merged.onion).toEqual({ ...DEFAULT_SETTINGS.onion, enabled: true });
  expect(merged.editor).toEqual(DEFAULT_SETTINGS.editor);
  expect(() => settingsPatchSchema.parse({ defaults: { width: 0 } })).toThrow();
});
