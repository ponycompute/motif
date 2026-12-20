import type { Slice } from "@motif/core";
import { useState } from "react";
import { Dialog } from "../ui/dialog";

/** What the dialog saves: the slice as the set_slice op takes it. */
export interface SliceChange {
  rename: string;
  x: number;
  y: number;
  width: number;
  height: number;
  center: Slice["center"] | null;
  pivot: Slice["pivot"] | null;
  color: string;
}

function NumberField({
  label,
  value,
  min,
  onChange,
}: {
  label: string;
  value: number;
  min?: number;
  onChange(value: number): void;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      <input
        type="number"
        step={1}
        min={min}
        value={Number.isNaN(value) ? "" : value}
        onChange={(event) => onChange(Math.round(event.target.valueAsNumber))}
      />
    </label>
  );
}

const whole = (...values: number[]) => values.every(Number.isInteger);

/** A slice's name, bounds, nine-slice middle, pivot and colour, or Delete. */
export function SliceDialog({
  slice,
  onSave,
  onDelete,
  onClose,
}: {
  slice: Slice;
  onSave(change: SliceChange): void;
  onDelete(): void;
  onClose(): void;
}) {
  const [name, setName] = useState(slice.name);
  const [x, setX] = useState(slice.x);
  const [y, setY] = useState(slice.y);
  const [width, setWidth] = useState(slice.width);
  const [height, setHeight] = useState(slice.height);
  const [nine, setNine] = useState(slice.center !== undefined);
  const [center, setCenter] = useState(
    slice.center ?? {
      x: Math.min(1, slice.width - 1),
      y: Math.min(1, slice.height - 1),
      width: Math.max(1, slice.width - 2),
      height: Math.max(1, slice.height - 2),
    },
  );
  const [hasPivot, setHasPivot] = useState(slice.pivot !== undefined);
  const [pivot, setPivot] = useState(
    slice.pivot ?? { x: Math.floor(slice.width / 2), y: slice.height },
  );
  const [color, setColor] = useState(slice.color ?? "#3b82f6");
  const trimmed = name.trim();
  const centerValid =
    !nine ||
    (whole(center.x, center.y, center.width, center.height) &&
      center.x >= 0 &&
      center.y >= 0 &&
      center.width >= 1 &&
      center.height >= 1 &&
      center.x + center.width <= width &&
      center.y + center.height <= height);
  const valid =
    trimmed.length > 0 &&
    trimmed.length <= 80 &&
    whole(x, y, width, height) &&
    width >= 1 &&
    height >= 1 &&
    centerValid &&
    (!hasPivot || whole(pivot.x, pivot.y));

  return (
    <Dialog title={`Slice "${slice.name}"`} onClose={onClose}>
      <form
        method="dialog"
        onSubmit={(event) => {
          if (!valid) {
            event.preventDefault();
            return;
          }
          onSave({
            rename: trimmed,
            x,
            y,
            width,
            height,
            center: nine ? center : null,
            pivot: hasPivot ? pivot : null,
            color,
          });
        }}
      >
        <label className="field wide">
          <span>Name</span>
          <input
            value={name}
            maxLength={80}
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        <div className="size-row">
          <NumberField label="X" value={x} onChange={setX} />
          <NumberField label="Y" value={y} onChange={setY} />
          <NumberField
            label="Width"
            value={width}
            min={1}
            onChange={setWidth}
          />
          <NumberField
            label="Height"
            value={height}
            min={1}
            onChange={setHeight}
          />
        </div>
        <label className="check">
          <input
            type="checkbox"
            checked={nine}
            onChange={(event) => setNine(event.target.checked)}
          />
          Nine-slice: the middle stretches, the corners keep their size
        </label>
        {nine && (
          <div className="size-row">
            {(["x", "y", "width", "height"] as const).map((key) => (
              <NumberField
                key={key}
                label={`Middle ${key}`}
                value={center[key]}
                onChange={(value) =>
                  setCenter((current) => ({ ...current, [key]: value }))
                }
              />
            ))}
          </div>
        )}
        <label className="check">
          <input
            type="checkbox"
            checked={hasPivot}
            onChange={(event) => setHasPivot(event.target.checked)}
          />
          Pivot: where engines place and turn the sprite
        </label>
        {hasPivot && (
          <div className="size-row">
            {(["x", "y"] as const).map((key) => (
              <NumberField
                key={key}
                label={`Pivot ${key}`}
                value={pivot[key]}
                onChange={(value) =>
                  setPivot((current) => ({ ...current, [key]: value }))
                }
              />
            ))}
          </div>
        )}
        <label className="field wide">
          <span>Colour</span>
          <input
            type="color"
            value={color}
            onChange={(event) => setColor(event.target.value)}
          />
        </label>
        <p className="hint">
          The middle and the pivot are measured from the slice's top-left
          corner.
        </p>
        {!valid && (
          <p className="warning">
            Use whole numbers; the middle must lie inside the slice.
          </p>
        )}
        <div className="dialog-actions">
          <button type="button" className="secondary danger" onClick={onDelete}>
            Delete
          </button>
          <span className="spacer" />
          <button type="button" className="secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={!valid}>
            Save
          </button>
        </div>
      </form>
    </Dialog>
  );
}
