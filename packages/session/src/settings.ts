import { MAX_SPRITE_SIZE } from "@motif/core";
import { z } from "zod";

const opaqueColor = z.string().regex(/^#[0-9a-f]{6}$/i);
const colorWithAlpha = z.string().regex(/^#[0-9a-f]{6}([0-9a-f]{2})?$/i);
const side = z.number().int().min(1).max(MAX_SPRITE_SIZE);

/** The user's preferences, shared by every project and by the browser and desktop editors. */
export const settingsSchema = z.object({
  editor: z.object({
    /** "system" follows the operating system's light or dark appearance. */
    theme: z.enum(["system", "light", "dark"]),
    showGrid: z.boolean(),
    /** "#rrggbbaa": the grid is drawn over the art, so it is usually faint. */
    gridColor: colorWithAlpha,
    checkerLight: opaqueColor,
    checkerDark: opaqueColor,
    /** What the mouse wheel does on the canvas; the other one needs Ctrl or ⌘. */
    wheel: z.enum(["zoom", "pan"]),
  }),
  onion: z.object({
    enabled: z.boolean(),
    before: z.number().int().min(0).max(4),
    after: z.number().int().min(0).max(4),
    opacity: z.number().min(0.05).max(0.9),
    /** Earlier frames reddish, later ones bluish, as in Aseprite. */
    tint: z.boolean(),
  }),
  defaults: z.object({
    width: side,
    height: side,
    keepPalette: z.boolean(),
    frameMs: z.number().int().min(10).max(10_000),
  }),
  agents: z.object({
    /**
     * Lets the Claude chat use the Claude account the user signed in to Claude Code with.
     * Off, it needs an Anthropic API key: Anthropic's terms do not clearly allow
     * subscription sign-in in other apps.
     */
    claudeSubscription: z.boolean(),
  }),
});

export type Settings = z.infer<typeof settingsSchema>;

export const DEFAULT_SETTINGS: Settings = {
  editor: {
    theme: "system",
    showGrid: true,
    gridColor: "#00000024",
    checkerLight: "#c8c8c8",
    checkerDark: "#9a9a9a",
    wheel: "zoom",
  },
  onion: { enabled: false, before: 1, after: 0, opacity: 0.3, tint: false },
  defaults: { width: 32, height: 32, keepPalette: true, frameMs: 100 },
  agents: { claudeSubscription: false },
};

export const settingsPatchSchema = z
  .object({
    editor: settingsSchema.shape.editor.partial(),
    onion: settingsSchema.shape.onion.partial(),
    defaults: settingsSchema.shape.defaults.partial(),
    agents: settingsSchema.shape.agents.partial(),
  })
  .partial();

export type SettingsPatch = z.infer<typeof settingsPatchSchema>;

const GROUPS = Object.keys(DEFAULT_SETTINGS) as (keyof Settings)[];

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * Reads saved settings from any version of Motif: unknown keys are dropped, and a value
 * that is missing or invalid falls back to its default on its own, so one bad field never
 * resets the rest.
 */
export function readSettings(raw: unknown): Settings {
  const source = isRecord(raw) ? raw : {};
  const result = structuredClone(DEFAULT_SETTINGS);
  for (const group of GROUPS) {
    const values = isRecord(source[group]) ? source[group] : {};
    const fields = settingsSchema.shape[group].shape as Record<
      string,
      z.ZodType
    >;
    const target = result[group] as Record<string, unknown>;
    for (const [key, schema] of Object.entries(fields)) {
      const parsed = schema.safeParse(values[key]);
      if (parsed.success) {
        target[key] = parsed.data;
      }
    }
  }
  return result;
}

export function mergeSettings(
  current: Settings,
  patch: SettingsPatch,
): Settings {
  return {
    editor: { ...current.editor, ...patch.editor },
    onion: { ...current.onion, ...patch.onion },
    defaults: { ...current.defaults, ...patch.defaults },
    agents: { ...current.agents, ...patch.agents },
  };
}
