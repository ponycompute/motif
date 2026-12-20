/** A Claude Code skill that tells the agent when to reach for Motif and how to work well with it. */
export function skillMarkdown(exportCommand: string): string {
  return `---
name: motif
description: Draw, animate, review and export pixel art and sprite animations with the Motif MCP tools. Use when the user wants a sprite, tile, icon, character animation or other pixel art for their game, wants to edit or recolour one, or wants sprites exported into the project as PNGs, sprite sheets or GIFs.
---

# Pixel art with Motif

Motif is a pixel-art editor the user can watch live in their browser while you draw. Its MCP server explains its conventions in its instructions; this is how to get good results.

## Before drawing
- Ask, or decide from the game's existing art, the canvas size (16x16 and 32x32 are typical for characters) and a small palette (4 to 16 colours). Look in the repository for existing sprites and match their size, palette and outline style.
- Call get_document. To change the canvas size, use resize_canvas, which keeps the drawing. new_sprite starts something new in a new tab.
- The user may have several documents open as tabs, and every tool works on the one in front. list_documents shows them; switch_document brings another to the front, in the user's editor too.
- If the user has the editor open, tell them the URL from get_document so they can watch.

## Drawing
- Block in the silhouette with paint_grid, then shading, then details. Keep each step a separate labelled change so the user can revert just that step.
- Look with screenshot after every step. Fix what you see, do not assume.
- Prefer clean single-pixel outlines, no stray pixels, and at most 2 or 3 shades per material.

## Animating
- Make frames as copies of the previous frame (edit_frames add with copyOf), change only what moves, and tag the run ("idle", "walk").
- Review with contact_sheet: the cyan outlines show what changed between frames. Then analyze: it reports identical frames, stray pixels, and a character sliding when it should stand still.
- Typical timings: idle 4 frames at 150-200 ms, walk 6-8 frames at 80-120 ms.

## Delivering
- Export into the game's asset folder with export and remember: true, so the user can regenerate assets later with \`${exportCommand}\` or from a build script.
- Sprite sheets come with a .json of frame rectangles, durations and tags in the layout Aseprite exports, which most engines (Phaser, Godot importers, Unity packages) read.
- Existing art can be opened with open_file: .aseprite and .pxo files with their layers, frames and tags, PNGs, and GIFs and animated PNGs as animations. A PNG sprite sheet opens as frames when you give frameWidth and frameHeight, or by itself when its frame data .json sits beside it. Look at the result with contact_sheet before editing, to check the frames were cut where you meant. An AI-generated image, or other pixel art drawn larger than its pixels, opens at its true resolution with restoreGrid: true (add transparentBackground: true to clear a solid or painted checkerboard background; a GIF or animated PNG is restored frame by frame on one grid); check the screenshot, and if the size looks wrong open it again with pixelSize or targetWidth and targetHeight.
- To hand the source art to someone who works in Aseprite, export with format "aseprite": it holds every layer, frame and tag.
`;
}
