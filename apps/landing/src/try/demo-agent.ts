import {
  type Actor,
  createSprite,
  DEFAULT_PALETTE,
  decodeRows,
  normalizeHexColor,
  type Op,
  type PixelWrite,
  type Sprite,
} from "@motif/core";
import { agentDisplayName, type Session } from "@motif/session";
import {
  IDLE_BOB,
  IDLE_FRAME_MS,
  SLIME_PALETTE,
  type SlimeParts,
  slimePartsRows,
} from "../art/slime";
import { GROUND_COLORS, GROUND_TILES, TILE_SIZE } from "../art/tiles";
import type { DemoCall, DemoCommand, DemoStatus } from "./messages";

/**
 * A stand-in for a coding agent: it edits the document through the same session an MCP
 * agent would, so the editor shows its strokes, names and history exactly as for a real one.
 * The drawing is scripted; there is no model behind it.
 */
const AGENT: Actor = {
  kind: "agent",
  id: "agent:demo",
  // Named the way the daemon names Claude Code's MCP client.
  name: agentDisplayName("claude-code"),
};
const STEP_MS = 650;

export function blankDemoSprite(): Sprite {
  return createSprite({
    id: crypto.randomUUID(),
    name: "Slime",
    width: 32,
    height: 32,
    palette: DEFAULT_PALETTE,
  });
}

export interface DemoAgent {
  run(command: DemoCommand): void;
}

export function createDemoAgent(
  session: Session,
  report: (status: DemoStatus) => void,
  onCall: (call: DemoCall) => void,
  stepMs = STEP_MS,
): DemoAgent {
  let busy = false;
  let resetting = false;
  let parts: SlimeParts | null = null;
  let animated = false;
  let grounded = false;
  let text = "";

  // The document can be replaced from the editor too (New…, Open…): start fresh then.
  session.subscribe((event) => {
    if (event.type === "reset" && !resetting) {
      parts = null;
      animated = false;
      grounded = false;
    }
  });

  const say = (line: string): void => {
    text = line;
    report({ busy, text });
  };
  const pause = (): Promise<void> =>
    new Promise((resolve) => setTimeout(resolve, stepMs));
  const submit = (
    tool: string,
    label: string,
    ops: Op[],
    clip?: ReturnType<Session["getPresence"]>,
  ) => {
    const transaction = session.submit(AGENT, {
      label,
      ops,
      clip: clip?.selection ?? undefined,
    });
    if (transaction) {
      onCall({ tool, detail: label });
    }
    return transaction;
  };

  /** Palette index for each colour, adding the ones the palette lacks. */
  const paletteFor = (label: string, wanted: readonly string[]): number[] => {
    const colors = () => session.getSprite().palette.colors;
    const missing = wanted.filter(
      (color) => !colors().includes(normalizeHexColor(color)),
    );
    if (missing.length > 0) {
      submit("edit_palette", label, [
        { type: "add_palette_colors", colors: missing },
      ]);
    }
    return wanted.map((color) => colors().indexOf(normalizeHexColor(color)));
  };
  const slimeColors = () => paletteFor("Add slime colours", SLIME_PALETTE);

  const firstFrame = (): string => session.getSprite().frames[0].id;
  const layer = (): string => {
    const sprite = session.getSprite();
    const pointed = session.getPresence()?.layer;
    // Drawing on a group is impossible, and on a tilemap layer it would edit the tiles.
    const drawable = sprite.layers.filter(
      (each) => !each.group && !each.tileset,
    );
    return (
      drawable.find((each) => each.id === pointed) ??
      drawable[drawable.length - 1]
    ).id;
  };

  /** The slime's pixels as writes, leaving the transparent ones alone. */
  const writes = (rows: string[], palette: number[]): PixelWrite[] =>
    rows.flatMap((row, y) =>
      [...row].flatMap((cell, x) =>
        cell === "." ? [] : [{ x, y, color: palette[Number(cell) - 1] }],
      ),
    );

  /** The whole canvas, transparent cells included, for frames the agent made itself. */
  const grid = (rows: string[], palette: number[]) => {
    const decoded = decodeRows(rows, "compact");
    decoded.pixels = decoded.pixels.map((value) =>
      value === 0 ? 0 : palette[value - 1],
    );
    return decoded;
  };

  const drawSlime = async (): Promise<void> => {
    if (parts) {
      say("There is a slime already. Try bigger eyes, or an idle animation.");
      return;
    }
    say("Adding the slime's colours…");
    const palette = slimeColors();
    await pause();
    const steps: [string, SlimeParts][] = [
      [
        "Block in the silhouette",
        { fill: false, details: false, bigEyes: false, shadow: false },
      ],
      [
        "Body and shading",
        { fill: true, details: false, bigEyes: false, shadow: false },
      ],
      [
        "Eyes and shine",
        { fill: true, details: true, bigEyes: false, shadow: false },
      ],
      [
        "Ground shadow",
        { fill: true, details: true, bigEyes: false, shadow: true },
      ],
    ];
    for (const [label, next] of steps) {
      say(`${label}…`);
      submit("draw", label, [
        {
          type: "set_pixels",
          target: { layer: layer(), frame: firstFrame() },
          pixels: writes(slimePartsRows(next), palette),
        },
      ]);
      parts = next;
      await pause();
    }
    say(
      "Done. Select its eyes with M and ask for bigger ones, or draw on it yourself.",
    );
  };

  const biggerEyes = async (): Promise<void> => {
    if (!parts) {
      say("Ask for a slime first.");
      return;
    }
    const presence = session.getPresence();
    const selected = presence?.selection;
    say(
      selected
        ? "Making the eyes bigger, inside your selection…"
        : "Making the eyes bigger…",
    );
    await pause();
    const palette = slimeColors();
    const next = { ...parts, bigEyes: true };
    const frames = session.getSprite().frames;
    const ops: Op[] = frames.map((frame, index) => ({
      type: "set_pixels",
      target: { layer: layer(), frame: frame.id },
      pixels: writes(
        slimePartsRows(next, animated ? (IDLE_BOB[index] ?? 0) : 0),
        palette,
      ),
    }));
    const done = submit("draw", "Bigger eyes", ops, presence);
    parts = next;
    say(
      done
        ? "Bigger eyes. Undo it from the activity list if you liked them small."
        : "Nothing to change there. Select the eyes, or clear the selection with Esc.",
    );
  };

  const animate = async (): Promise<void> => {
    if (!parts) {
      say("Ask for a slime first.");
      return;
    }
    if (animated) {
      say("It has an idle already. Press play in the timeline.");
      return;
    }
    say("Adding three frames…");
    const first = firstFrame();
    submit("edit_frames", "Idle frames", [
      { type: "update_frame", frame: first, durationMs: IDLE_FRAME_MS },
      ...IDLE_BOB.slice(1).map(
        (): Op => ({
          type: "add_frame",
          copyOf: first,
          durationMs: IDLE_FRAME_MS,
        }),
      ),
    ]);
    await pause();
    const palette = slimeColors();
    const frames = session.getSprite().frames;
    for (
      let index = 1;
      index < IDLE_BOB.length && index < frames.length;
      index++
    ) {
      say(`Frame ${index + 1}: lifting it ${IDLE_BOB[index]} px…`);
      submit("paint_grid", `Idle frame ${index + 1}`, [
        {
          type: "paint_grid",
          target: { layer: layer(), frame: frames[index].id },
          at: { x: 0, y: 0 },
          grid: grid(slimePartsRows(parts, IDLE_BOB[index]), palette),
        },
      ]);
      await pause();
    }
    submit("edit_frames", "Tag idle", [
      {
        type: "set_tag",
        name: "idle",
        fromFrame: frames[0].id,
        toFrame: frames[Math.min(IDLE_BOB.length, frames.length) - 1].id,
      },
    ]);
    animated = true;
    say("Done. Press play in the timeline, or watch the preview.");
  };

  const ground = async (): Promise<void> => {
    if (grounded) {
      say("The ground is there already. Draw on it with T, tile by tile.");
      return;
    }
    const { width, height } = session.getSprite();
    const columns = Math.floor(width / TILE_SIZE);
    const row = Math.min(3, Math.floor(height / TILE_SIZE) - 1);
    if (columns < 1 || row < 0) {
      say("This canvas is too small for 8×8 tiles.");
      return;
    }
    say("Drawing three 8×8 tiles…");
    const palette = paletteFor("Add ground colours", GROUND_COLORS);
    await pause();
    submit("edit_tilesets", "Ground tileset", [
      {
        type: "add_tileset",
        name: "Ground",
        tileWidth: TILE_SIZE,
        tileHeight: TILE_SIZE,
      },
    ]);
    const tilesets = session.getSprite().tilesets;
    const tileset = tilesets[tilesets.length - 1].id;
    submit(
      "edit_tilesets",
      "Grass tiles",
      GROUND_TILES.map(
        (rows): Op => ({
          type: "set_tile",
          tileset,
          pixels: [...rows.join("")].map((cell) => palette[Number(cell) - 1]),
        }),
      ),
    );
    await pause();
    say("Placing them on a tilemap layer under the slime…");
    submit("edit_layers", "Ground layer", [
      { type: "add_layer", name: "Ground", index: 0, tileset },
    ]);
    const map = session.getSprite().layers[0].id;
    submit(
      "edit_tilesets",
      "Lay the ground",
      session.getSprite().frames.map(
        (frame): Op => ({
          type: "set_tiles",
          target: { layer: map, frame: frame.id },
          cells: Array.from({ length: columns }, (_, column) => ({
            column,
            row,
            tile: (column % GROUND_TILES.length) + 1,
          })),
        }),
      ),
    );
    grounded = true;
    await pause();
    say("Done. Redraw one tile and it changes everywhere it is used.");
  };

  const startOver = (): void => {
    resetting = true;
    session.reset(blankDemoSprite());
    resetting = false;
    parts = null;
    animated = false;
    grounded = false;
    say("A blank canvas. Ask for a slime, or draw your own.");
  };

  return {
    run(command) {
      if (busy) {
        return;
      }
      busy = true;
      const work =
        command === "slime"
          ? drawSlime()
          : command === "eyes"
            ? biggerEyes()
            : command === "idle"
              ? animate()
              : command === "ground"
                ? ground()
                : Promise.resolve(startOver());
      void work
        .catch((error: unknown) =>
          say(error instanceof Error ? error.message : String(error)),
        )
        .finally(() => {
          busy = false;
          report({ busy, text });
        });
    },
  };
}
