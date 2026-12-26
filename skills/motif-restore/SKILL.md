---
name: motif-restore
description: Turns pixel art that was enlarged or AI-generated back into real pixel art, one pixel per art pixel, using Motif's grid restore. Use when a PNG or GIF looks like pixel art but its pixels are blurry, uneven or many screen pixels wide, such as AI-generated sprites, upscaled art or screenshots, and the user wants it cleaned up, snapped to a grid, downscaled to its true size, given a transparent background, or made ready to edit or use in a game. Not for turning photos or smooth illustrations into pixel art.
license: MIT
compatibility: Needs the motif command or the Motif MCP server.
---

# Restoring a pixel grid

Motif finds the uneven grid in the image, gives each cell one colour and merges near-identical shades. Do not resize the image yourself first: that destroys the grid it looks for.

## 1. Look at the image

Note whether it is one sprite, a sheet of frames, or a GIF; whether the background should be transparent; and roughly how many art pixels wide the subject is. You need that estimate to judge the result. Count the blocks across a small feature and scale up.

If there are no blocks, only smooth shading, it is not enlarged pixel art. Say so, and offer to draw it as a sprite with the picture as a guide (`add_reference_image` in Motif) instead.

## 2. Restore

**To edit it next**, with the `motif` MCP tools: `open_file` with `restoreGrid: true`, plus `transparentBackground: true` for a sprite on a solid or painted-checkerboard background. It opens in a new tab.

**To get a file, or for many files**, in a terminal:

```sh
motif restore in.png out.png --transparent --json
```

The output can be `.png`, `.gif` or `.aseprite`. The original is left alone as long as the output has another name.

| Input                       | MCP                                                   | Terminal           |
| --------------------------- | ----------------------------------------------------- | ------------------ |
| Sheet of frames             | `frameWidth`, `frameHeight` in the image's own pixels | `--sheet <w>x<h>`  |
| GIF or animated PNG         | nothing extra                                         | nothing extra      |
| Size of the art is known    | `targetWidth`, `targetHeight`                         | `--size <w>x<h>`   |
| Size of one block is known  | `pixelSize`, may be fractional                        | `--pixel-size <n>` |
| Too many or too few colours | `maxColors`                                           | `--max-colors <n>` |

Restore the frames of one animation together, as a sheet or GIF, never one by one: together they share a grid and a palette, so nothing jitters.

## 3. Check it

Always look at the result: `screenshot` in Motif, or open the output file. Confidence is a hint, not proof. A smooth picture with no grid at all can score 0.5, while the terminal command only exits with 3 (written, but the grid was faint) below 0.4.

- **Size is about half or double your estimate**: it locked onto the wrong spacing. Run it again with the block size or the art's size.
- **Thin lines broken, eyes missing**: same remedy, with the size you counted.
- **Speckled flat areas**: lower the colour limit, to 8 or 16.
- **Two materials became one colour**: raise it.
- **The background ate into the subject, or is still there**: restore without transparency and clear it in Motif with `draw` and a `fill` of colour 0.
- **"No pixel grid stands out"**: give the block size, or accept that it is not pixel art.

## 4. Finish

Empty edges are trimmed, so the canvas is rarely a round size. For a game, open the art in Motif and use `resize_canvas` to 16x16, 32x32 or whatever the other sprites use, with `anchor: "bottom"` for characters. Then clean up by hand what generated art usually gets wrong: stray pixels (`analyze` lists them), uneven outlines and nearly equal colours.

Tell the user the original and restored sizes, the colour count, and anything you corrected or could not.
