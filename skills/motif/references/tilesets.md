# Tiles and level maps in Motif

A tileset holds same-sized tiles; a tilemap layer places them on a grid. Redrawing a tile changes it everywhere it is placed. For one lone tile, an ordinary sprite of that size is enough.

## Steps

1. Make a canvas that is a whole number of tiles, such as 64x64 for 4x4 tiles of 16x16.
2. Add the tileset and its tiles in one `edit_tilesets` call. Tiles are numbered from 1 in the order added:

   ```json
   {
     "label": "ground tiles",
     "actions": [
       { "type": "add", "name": "ground", "tileWidth": 4, "tileHeight": 4 },
       { "type": "set_tile", "tileset": "T1", "rows": ["2222", "2322", "1111", "1111"] },
       { "type": "set_tile", "tileset": "T1", "rows": ["1111", "1411", "1111", "1114"] }
     ]
   }
   ```

3. Add a layer that uses it: `edit_layers` with `{ "type": "add", "name": "map", "tileset": "T1" }`. It has to exist before you can place tiles.
4. Place tiles with `edit_tilesets` and `place`. `column` and `row` count tiles, not pixels, and tile 0 empties a cell.
5. `screenshot` with `grid: false`; `read_tiles` with the layer shows the numbers.

To change a tile later, use `set_tile` with its `tile` number. Leaving the number out adds a new tile. The drawing tools also work on a tilemap layer, and also change every copy.

## Checking seams

Place each repeating tile in a block of at least 3x3 and take a screenshot with `grid: false`. Look for:

- lines where edges meet: the right column has to continue into the left, and the bottom row into the top
- one bright or unusual pixel that turns into a visible pattern when repeated. Calm it, or move it into a second variant used now and then.

## A useful first set

Ground for a platformer: top, fill, left edge, right edge, two outer corners, plus one variant of top and of fill. Draw the left side only and place the right with `flipX: true` when the light allows it. Square tiles can also be turned: `diagonal` with `flipX` is a quarter turn clockwise.

## Export

`export` with `format: "tileset"` writes the tiles in one PNG and a `.json` with the tile size and every tilemap layer's cells. To use it:

- Cells run row by row. 0 is empty, and tile `n` is at position `n - 1` in the image.
- A flipped cell has flag bits added. The `.json` lists them under `flags`: use `cell & tileMask` for the tile number (in JavaScript add `>>> 0` when testing flags).
- The flag bits are not Tiled's. When writing a Tiled map, translate each one: horizontal `0x80000000`, vertical `0x40000000`, diagonal `0x20000000`.

For a picture of the finished level, export `png` as well.
