import type { RotateScaleOptions } from "@motif/core";
import { useRef, useState } from "react";
import { Dialog } from "../ui/dialog";

/**
 * Rotation by any angle and scaling, previewed live on the floating pixels. Apply places
 * them; Cancel puts them back as they were.
 */
export function TransformDialog({
  onChange,
  onApply,
  onCancel,
}: {
  /** Previews the options; false when the result would be too large to make. */
  onChange(options: RotateScaleOptions): boolean;
  onApply(): void;
  onCancel(): void;
}) {
  const [angle, setAngle] = useState(0);
  const [width, setWidth] = useState(100);
  const [height, setHeight] = useState(100);
  const [locked, setLocked] = useState(true);
  const [smooth, setSmooth] = useState(true);
  const [tooLarge, setTooLarge] = useState(false);
  // The dialog closes after Apply too; only a close without it cancels.
  const applied = useRef(false);
  const valid = [width, height].every(
    (percent) => Number.isFinite(percent) && percent >= 1 && percent <= 1600,
  );

  const update = (next: {
    angle?: number;
    width?: number;
    height?: number;
    smooth?: boolean;
  }): void => {
    const values = { angle, width, height, smooth, ...next };
    setAngle(values.angle);
    setWidth(values.width);
    setHeight(values.height);
    setSmooth(values.smooth);
    if (
      Number.isFinite(values.angle) &&
      [values.width, values.height].every(
        (percent) => percent >= 1 && percent <= 1600,
      )
    ) {
      setTooLarge(
        !onChange({
          angle: values.angle,
          scaleX: values.width / 100,
          scaleY: values.height / 100,
          smooth: values.smooth,
        }),
      );
    }
  };

  return (
    <Dialog
      title="Rotate and scale"
      onClose={() => {
        if (!applied.current) {
          onCancel();
        }
      }}
    >
      <form
        method="dialog"
        onSubmit={(event) => {
          if (!valid || tooLarge) {
            event.preventDefault();
            return;
          }
          applied.current = true;
          onApply();
        }}
      >
        <label className="field wide">
          <span>Angle</span>
          <span className="opacity-row">
            <input
              type="range"
              min={-180}
              max={180}
              value={angle}
              aria-label="Angle slider"
              onChange={(event) =>
                update({ angle: Number(event.target.value) })
              }
            />
            <input
              type="number"
              className="short-number"
              min={-360}
              max={360}
              value={angle}
              aria-label="Angle in degrees"
              onChange={(event) =>
                update({ angle: Number(event.target.value) })
              }
            />
            °
          </span>
        </label>
        <div className="field wide">
          <span>Size</span>
          <span className="size-row">
            <input
              type="number"
              min={1}
              max={1600}
              value={width}
              aria-label="Width percent"
              onChange={(event) => {
                const value = Number(event.target.value);
                update(
                  locked ? { width: value, height: value } : { width: value },
                );
              }}
            />
            % ×
            <input
              type="number"
              min={1}
              max={1600}
              value={height}
              aria-label="Height percent"
              onChange={(event) => {
                const value = Number(event.target.value);
                update(
                  locked ? { width: value, height: value } : { height: value },
                );
              }}
            />
            %
          </span>
        </div>
        <label className="check">
          <input
            type="checkbox"
            checked={locked}
            onChange={(event) => setLocked(event.target.checked)}
          />
          Keep proportions
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={smooth}
            onChange={(event) => update({ smooth: event.target.checked })}
          />
          Smooth edges: keeps diagonal lines clean when turning
        </label>
        {tooLarge && (
          <p className="warning" role="alert">
            That size is too large. Choose a smaller percentage.
          </p>
        )}
        <p className="hint">
          Pixels keep the sprite's own colours. Each change starts again from
          the original pixels.
        </p>
        <div className="dialog-actions">
          <span className="spacer" />
          <button type="button" className="secondary" onClick={onCancel}>
            Cancel
          </button>
          <button
            type="submit"
            className="primary"
            disabled={!valid || tooLarge}
          >
            Apply
          </button>
        </div>
      </form>
    </Dialog>
  );
}
