import type { Tileset } from "@motif/core";

/**
 * The tile grid of the active tilemap layer, with the cells the tile tool is placing
 * outlined.
 */
export function TileGridOverlay({
  tileset,
  width,
  height,
  scale,
  placing,
  active,
}: {
  tileset: Tileset;
  width: number;
  height: number;
  scale: number;
  /** Cells being placed, as [column, row]. */
  placing: readonly (readonly [number, number])[];
  /** The tile tool is in hand: the grid shows clearly. */
  active: boolean;
}) {
  const { tileWidth, tileHeight } = tileset;
  let lines = "";
  for (let x = tileWidth; x < width; x += tileWidth) {
    lines += `M${x} 0V${height}`;
  }
  for (let y = tileHeight; y < height; y += tileHeight) {
    lines += `M0 ${y}H${width}`;
  }
  return (
    <div className={active ? "tile-grid active" : "tile-grid"}>
      <svg
        className="tile-grid-svg"
        viewBox={`0 0 ${width} ${height}`}
        width={width * scale}
        height={height * scale}
        aria-hidden="true"
      >
        <path className="tile-lines" d={lines} />
        {placing.map(([column, row]) => (
          <rect
            key={`${column},${row}`}
            className="tile-placing"
            x={column * tileWidth}
            y={row * tileHeight}
            width={tileWidth}
            height={tileHeight}
          />
        ))}
      </svg>
    </div>
  );
}
