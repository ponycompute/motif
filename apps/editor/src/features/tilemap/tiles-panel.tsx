import type { Sprite, Tileset } from "@motif/core";
import type { DocumentClient } from "../session/document-client";
import { IconButton } from "../ui/icon-button";
import {
  FlipHorizontal2,
  FlipVertical2,
  Plus,
  RotateCw,
} from "../ui/pixel-icons";
import {
  flipShownX,
  flipShownY,
  orientationFor,
  type TileOrientation,
  turnShown,
} from "./tile-orientation";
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
  orientation,
  onOrient,
}: {
  client: DocumentClient;
  sprite: Sprite;
  tileset: Tileset;
  selected: number;
  onSelect(tile: number): void;
  /** How the tile tool turns the tile it places. */
  orientation: TileOrientation;
  onOrient(orientation: TileOrientation): void;
}) {
  const { tileWidth, tileHeight, tiles } = tileset;
  const square = tileWidth === tileHeight;
  // A quarter turn needs a square tile; a turned choice is dropped for other tilesets.
  const shown = orientationFor(tileset, orientation);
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
      {selected > 0 && (
        <div className="tile-placing-row">
          <span
            className="tile-placing-preview"
            title="The tile as it will be placed"
          >
            <TileThumbnail
              sprite={sprite}
              tile={tiles[selected]}
              width={tileWidth}
              height={tileHeight}
              orientation={shown}
            />
          </span>
          <IconButton
            icon={FlipHorizontal2}
            label="Place flipped left to right"
            size={14}
            className="compact"
            onClick={() => onOrient(flipShownX(shown))}
          />
          <IconButton
            icon={FlipVertical2}
            label="Place flipped top to bottom"
            size={14}
            className="compact"
            onClick={() => onOrient(flipShownY(shown))}
          />
          <IconButton
            icon={RotateCw}
            label={
              square
                ? "Place turned a quarter clockwise"
                : "Only square tiles can be turned"
            }
            size={14}
            className="compact"
            disabled={!square}
            onClick={() => onOrient(turnShown(shown))}
          />
          {shown !== 0 && (
            <button
              type="button"
              className="link-button"
              onClick={() => onOrient(0)}
            >
              Reset
            </button>
          )}
        </div>
      )}
      <p className="hint">
        The tile tool (T) places the chosen tile, right click clears. Drawing on
        this layer edits its tiles everywhere they are placed.
      </p>
    </section>
  );
}
