import { MAX_TILE_SIZE, type Sprite } from "@motif/core";
import { useState } from "react";
import type { ClientOp } from "../session/document-client";
import { Dialog } from "../ui/dialog";

const NEW_TILESET = "";

/** Makes a tilemap layer, of an existing tileset or of a new one with a tile size. */
export function TilemapLayerDialog({
  sprite,
  placement,
  onCreate,
  onClose,
}: {
  sprite: Sprite;
  /** Where the new layer goes in the stack. */
  placement: { index?: number; parent?: string };
  onCreate(ops: ClientOp[]): void;
  onClose(): void;
}) {
  const [tileset, setTileset] = useState(sprite.tilesets[0]?.id ?? NEW_TILESET);
  const fallback = Math.min(16, sprite.width, sprite.height);
  const [tileWidth, setTileWidth] = useState(fallback);
  const [tileHeight, setTileHeight] = useState(fallback);
  const sizeValid = [tileWidth, tileHeight].every(
    (side) => Number.isInteger(side) && side >= 1 && side <= MAX_TILE_SIZE,
  );
  const valid = tileset !== NEW_TILESET || sizeValid;

  return (
    <Dialog title="New tilemap layer" onClose={onClose}>
      <form
        method="dialog"
        onSubmit={(event) => {
          if (!valid) {
            event.preventDefault();
            return;
          }
          const id =
            tileset === NEW_TILESET ? `T${sprite.nextTilesetNumber}` : tileset;
          onCreate([
            ...(tileset === NEW_TILESET
              ? [{ type: "add_tileset" as const, tileWidth, tileHeight }]
              : []),
            {
              type: "add_layer",
              name: `Tilemap ${sprite.nextLayerNumber}`,
              tileset: id,
              ...placement,
            },
          ]);
        }}
      >
        <label className="field wide">
          <span>Tileset</span>
          <select
            value={tileset}
            onChange={(event) => setTileset(event.target.value)}
          >
            {sprite.tilesets.map((each) => (
              <option key={each.id} value={each.id}>
                {each.name} ({each.tileWidth}×{each.tileHeight})
              </option>
            ))}
            <option value={NEW_TILESET}>New tileset…</option>
          </select>
        </label>
        {tileset === NEW_TILESET && (
          <div className="field wide">
            <span>Tile size</span>
            <span className="size-row">
              <input
                type="number"
                min={1}
                max={MAX_TILE_SIZE}
                value={tileWidth}
                aria-label="Tile width"
                onChange={(event) => setTileWidth(Number(event.target.value))}
              />
              ×
              <input
                type="number"
                min={1}
                max={MAX_TILE_SIZE}
                value={tileHeight}
                aria-label="Tile height"
                onChange={(event) => setTileHeight(Number(event.target.value))}
              />
            </span>
          </div>
        )}
        <p className="hint">
          A tilemap layer is a grid of tiles. Place tiles with the tile tool
          (T); drawing on one copy of a tile changes every copy.
        </p>
        <div className="dialog-actions">
          <span className="spacer" />
          <button type="button" className="secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={!valid}>
            Create
          </button>
        </div>
      </form>
    </Dialog>
  );
}
