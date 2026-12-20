import type { Rect, Slice } from "@motif/core";

const DEFAULT_SLICE_COLOR = "#3b82f6";

/**
 * Slices drawn over the canvas: each outline in its colour with its name, the nine-slice
 * middle dashed, and the pivot as a small cross. Faint unless the slice tool is in hand.
 */
export function SliceOverlay({
  slices,
  draft,
  width,
  height,
  scale,
  active,
}: {
  slices: readonly Slice[];
  /** The slice being marked out, if any. */
  draft: Rect | null;
  width: number;
  height: number;
  scale: number;
  active: boolean;
}) {
  return (
    <div className={active ? "slices active" : "slices"} aria-hidden="true">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        width={width * scale}
        height={height * scale}
        aria-hidden="true"
      >
        {slices.map((slice) => {
          const color = slice.color ?? DEFAULT_SLICE_COLOR;
          return (
            <g key={slice.name} stroke={color}>
              <rect
                className="slice-bounds"
                x={slice.x}
                y={slice.y}
                width={slice.width}
                height={slice.height}
              />
              {slice.center && (
                <rect
                  className="slice-center"
                  x={slice.x + slice.center.x}
                  y={slice.y + slice.center.y}
                  width={slice.center.width}
                  height={slice.center.height}
                />
              )}
              {slice.pivot && (
                <path
                  className="slice-pivot"
                  d={`M${slice.x + slice.pivot.x - 0.6} ${slice.y + slice.pivot.y}h1.2M${slice.x + slice.pivot.x} ${slice.y + slice.pivot.y - 0.6}v1.2`}
                />
              )}
            </g>
          );
        })}
        {draft && (
          <rect
            className="slice-bounds draft"
            x={draft.x}
            y={draft.y}
            width={draft.width}
            height={draft.height}
          />
        )}
      </svg>
      {slices.map((slice) => (
        <span
          key={slice.name}
          className="slice-label"
          style={{
            left: slice.x * scale,
            top: slice.y * scale,
            background: slice.color ?? DEFAULT_SLICE_COLOR,
          }}
        >
          {slice.name}
        </span>
      ))}
    </div>
  );
}
