---
name: motif
description: Draws, edits, animates and exports pixel art with the Motif editor's MCP tools, on a canvas the user watches live. Use when the user wants a sprite, character, item, icon, tile, tileset or level map, or an animation such as an idle, walk or attack; when they want existing pixel art (.aseprite, .pxo, PNG, sprite sheet, GIF) edited, recoloured or animated; or when they want sprites exported into a game as PNGs, sprite sheets or GIFs. Also use when they mention Motif or a .motif folder.
license: MIT
compatibility: Needs the Motif MCP server, which the motif install command connects.
---

# Pixel art with Motif

The tools named here belong to the `motif` MCP server (`motif:get_document`, which some agents show as `mcp__motif__get_document`). If they are missing, Motif is not connected: ask the user to run `motif install claude` (or `codex`, `cursor`, `gemini`) in the project and restart the agent. If there is no such command, point them to https://github.com/ponycompute/motif. Do not fall back to generating a PNG with a script unless they agree.

Read the reference for the job before starting it:

- **Animating anything**: [references/animation.md](references/animation.md)
- **Tiles, tilesets, level maps**: [references/tilesets.md](references/tilesets.md)
- **Loading exports in a game, UI panels, pivots**: [references/game-engines.md](references/game-engines.md)

An image where each art pixel is a blurry block of many screen pixels (AI-generated, upscaled, a screenshot) has to be restored before it can be edited. Open it with `open_file` and `restoreGrid: true`; the `motif-restore` skill, if present, covers judging the result.

## 1. Match the game

1. Look in the repository for existing sprites and how the code loads them. Match their size, palette, outline style and light direction. `open_file` on one shows its exact palette in `get_document`.
2. With nothing to match, choose 16x16 or 32x32 and 4 to 8 colours, say so in one line, and go on. Do not stop to ask.
3. Call `get_document`. It also gives the URL where the user can watch: tell them before you draw.
4. Call `list_documents` when the work may already be open. Editing the open tab keeps its layers, slices and remembered exports; reopening an exported PNG gives one flat layer without them.

Use `new_sprite` for new work. It opens its own tab, so it never costs the user their drawing.

## 2. Choose a palette

Build it as ramps, dark to light, one per material: 2 or 3 steps each, sharing the darkest colour as the outline. Shift hue along a ramp (shadows towards blue or purple, highlights towards yellow) instead of only changing brightness. Order matters: the first colour is index 1, which you type as `1` in every grid.

## 3. Draw in passes

Give each pass its own call and a label the user would recognise, so they can revert one without the others. Give every call you make for the same request the same `task` text, such as "blue cape", so they can also revert the whole request in one step.

1. **Silhouette**: the whole shape with `paint_grid`, in one flat colour plus outline. It should be recognisable with no detail inside.
2. **Shading**: one light direction, top left by default. Light and shadow follow the form; do not run a dark band around every edge.
3. **Details**: eyes, trim, highlights. At 16x16 an eye is 1 or 2 pixels.

Work out each `paint_grid` row in full: all rows the same width, and `.` erases what was there. For a small fix, paint a small block or use `draw` with `pixels`, not the whole sprite again.

Put parts that will move separately (arm, weapon, shadow) on their own layers, named. With more than one layer or frame, every drawing call has to say which.

To try a variation, `duplicate` the layer with `edit_layers` and change the copy. Merge layers (`merge_down`, or `merge_group` for a whole group) only when the user wants fewer: merged parts can no longer move separately.

## 4. Look, then fix

After each pass:

1. `screenshot` and compare it with what you meant. Coordinates on the edges tell you where to correct.
2. `screenshot` with `grid: false` to judge it as art.
3. `analyze` before you call it done. Stray pixels are nearly always mistakes. "Pixels unlike all their neighbours" are often deliberate, such as an eye glint: check each one.

Look for: outlines with doubled corners (a diagonal should step one pixel at a time), the shape touching the canvas edge where it should not, and parts that merge because neighbouring colours are too close.

To correct, prefer `transform` (move, flip, replace a colour) to repainting. Its `outline` step draws a clean 1 px outline around a finished shape; leave 1 px free at the canvas edge. For another colour scheme, `adjust_colors` turns the hue and keeps the shading: scope `palette` recolours every frame at once, and `colors` limits it to one ramp. Avoid `rotate` and scaling on small sprites: scaling works from the centre, so it pushes feet off the canvas, and both damage outlines. Redraw those rows instead.

## Working beside the user

- "This", "here", "the selected part": call `get_selection`, then pass `clipToSelection: true`.
- They may have painted since you last looked. Read again with `read_pixels` or `screenshot` before editing something you drew earlier, and keep what they changed.
- `undo` takes back your own latest edit. Pass `wholeTask: true` to take back everything you did for that request. Use `get_history` and a `transactionId` for any other, and do not revert the user's edits unless asked.

## 5. Export

Unless they asked only for a drawing, `export` into the folder the game already loads from, with `remember: true`:

- one image: `format: "png"`
- animation for a game: `format: "spritesheet"`, which also writes a `.json` with frames, durations and tags
- preview to share: `format: "gif"` with `scale: 8` or so
- to carry on in Aseprite: `format: "aseprite"`

Keep game files at scale 1 and let the engine enlarge them. Remembered exports are written again by `motif export` in a terminal, build script or CI, for every open document; `export` with no arguments does it for the document in front only.

Finish by telling the user what you made (size, colours, frames), the files written, and the editor URL.
