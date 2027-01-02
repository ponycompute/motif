import { isDirectColor, type Sprite } from "@motif/core";
import {
  colorHex,
  hexToDrawingColor,
  swatchColor,
} from "../palette/sprite-colors";
import { Dialog } from "../ui/dialog";
import type { EffectResult, OutlineDraft } from "./effects";

/** A one-pixel outline around the drawing, previewed live on the canvas. */
export function OutlineDialog({
  sprite,
  draft,
  result,
  scope,
  onChange,
  onApply,
  onClose,
}: {
  sprite: Sprite;
  draft: OutlineDraft;
  result: EffectResult;
  /** What gets the outline, in words. */
  scope: string;
  onChange(draft: OutlineDraft): void;
  onApply(): void;
  onClose(): void;
}) {
  const hex = colorHex(sprite, draft.color) ?? "#000000";
  return (
    <Dialog title="Outline" className="effect-dialog" onClose={onClose}>
      <form method="dialog" onSubmit={onApply}>
        <fieldset>
          <legend>Colour</legend>
          <div className="swatches" role="listbox" aria-label="Outline colour">
            {sprite.palette.colors.map((color, index) => {
              const value = swatchColor(sprite, index);
              const selected = value === draft.color;
              return (
                index > 0 && (
                  <button
                    // biome-ignore lint/suspicious/noArrayIndexKey: palette indices are stable identities.
                    key={index}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    className={selected ? "swatch primary" : "swatch"}
                    style={{ background: color }}
                    title={`${index} · ${color}`}
                    aria-label={`Colour ${index}, ${color}`}
                    onClick={() => onChange({ ...draft, color: value })}
                  />
                )
              );
            })}
            {isDirectColor(sprite.colorMode) && (
              <input
                type="color"
                className="color-picker"
                aria-label="Any outline colour"
                title="Any colour"
                value={hex.slice(0, 7)}
                onChange={(event) =>
                  onChange({
                    ...draft,
                    color: hexToDrawingColor(sprite, event.target.value),
                  })
                }
              />
            )}
          </div>
        </fieldset>
        <fieldset className="presets">
          <legend>Where</legend>
          <button
            type="button"
            aria-pressed={draft.placement === "outside"}
            title="On the empty pixels around the drawing, which grows by 1 pixel"
            onClick={() => onChange({ ...draft, placement: "outside" })}
          >
            Outside
          </button>
          <button
            type="button"
            aria-pressed={draft.placement === "inside"}
            title="Over the drawing's own edge, which keeps its size"
            onClick={() => onChange({ ...draft, placement: "inside" })}
          >
            Inside
          </button>
        </fieldset>
        <label className="check">
          <input
            type="checkbox"
            checked={draft.corners}
            onChange={(event) =>
              onChange({ ...draft, corners: event.target.checked })
            }
          />
          Fill corners: thicker diagonals and square corners
        </label>
        <p className="hint" role="status">
          {result.ops.length > 0
            ? `Outlines ${scope}.`
            : `There is nothing to outline in ${scope}.`}
        </p>
        <div className="dialog-actions">
          <span className="spacer" />
          <button type="button" className="secondary" onClick={onClose}>
            Cancel
          </button>
          <button
            type="submit"
            className="primary"
            disabled={result.ops.length === 0}
          >
            Apply
          </button>
        </div>
      </form>
    </Dialog>
  );
}
