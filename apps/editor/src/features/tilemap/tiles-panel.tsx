import type { Sprite, Tileset } from "@motif/core";
import { Plus } from "lucide-react";
import type { DocumentClient } from "../session/document-client";
import { IconButton } from "../ui/icon-button";
import { TileThumbnail } from "./tile-thumbnail";

/**
 * The tiles of the active tilemap layer's tileset. The tile tool places the chosen tile;
 * the empty tile clears cells. Drawing tools edit tiles where they are placed.
 */
export function TilesPanel({
  client,
  sprite,
  tileset,
  selected,
  onSelect,
}: {
  client: DocumentClient;
  sprite: Sprite;
  tileset: Tileset;
  selected: number;
  onSelect(tile: number): void;
}) {
  const { tileWidth, tileHeight, tiles } = tileset;
  return (
    <section className="panel tiles-panel">
      <header className="panel-header">
        <h2>Tiles</h2>
        <span className="panel-meta">
          {tileset.name} · {tileWidth}×{tileHeight}
        </span>
        <IconButton
          icon={Plus}
          label="New empty tile"
          size={14}
          className="compact"
          onClick={() => {
            client.submit(`Add tile to ${tileset.name}`, [
              {
                type: "set_tile",
                tileset: tileset.id,
                pixels: new Array<number>(tileWidth * tileHeight).fill(0),
              },
            ]);
            onSelect(tiles.length);
          }}
        />
      </header>
      <div className="tiles" role="listbox" aria-label="Tiles">
        {tiles.map((tile, index) => (
          <button
            // Tiles are addressed by number, which never changes.
            // biome-ignore lint/suspicious/noArrayIndexKey: the index is the tile's id.
            key={index}
            type="button"
            role="option"
            aria-selected={index === selected}
            className={index === selected ? "tile selected" : "tile"}
            title={index === 0 ? "Empty: clears cells" : `Tile ${index}`}
            onClick={() => onSelect(index)}
          >
            {index === 0 ? (
              <span className="tile-empty" />
            ) : (
              <TileThumbnail
                sprite={sprite}
                tile={tile}
                width={tileWidth}
                height={tileHeight}
              />
            )}
          </button>
        ))}
      </div>
      <p className="hint">
        The tile tool (T) places the chosen tile, right click clears. Drawing on
        this layer edits its tiles everywhere they are placed.
      </p>
    </section>
  );
}
