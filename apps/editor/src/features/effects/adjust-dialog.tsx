import type { Sprite } from "@motif/core";
import { useState } from "react";
import { Dialog } from "../ui/dialog";
import type { AdjustDraft, EffectResult } from "./effects";

const SLIDERS = [
  { key: "hue", label: "Hue", limit: 180, unit: "°" },
  { key: "saturation", label: "Saturation", limit: 100, unit: "%" },
  { key: "lightness", label: "Lightness", limit: 100, unit: "%" },
] as const;

const colours = (count: number): string =>
  `${count} ${count === 1 ? "colour" : "colours"}`;

function describe(
  draft: AdjustDraft,
  result: EffectResult,
  scope: string,
  selected: boolean,
): string {
  if (draft.scope === "palette") {
    const which = selected
      ? "the palette colours used in the selection"
      : "the whole palette";
    return result.recolored > 0
      ? `Changes ${colours(result.recolored)} in the palette, on every layer and frame.`
      : `Changes ${which}, on every layer and frame.`;
  }
  const parts = [`Changes only ${scope}.`];
  if (result.added > 0) {
    parts.push(`Adds ${colours(result.added)} to the palette.`);
  }
  if (result.approximated > 0) {
    parts.push(
      `The palette is full, so ${colours(result.approximated)} will use the nearest one in it.`,
    );
  }
  return parts.join(" ");
}

/** A number field that lets a lone "-" stand while a negative number is typed. */
function AmountInput({
  label,
  limit,
  value,
  onChange,
}: {
  label: string;
  limit: number;
  value: number;
  onChange(value: number): void;
}) {
  const [typed, setTyped] = useState<string | null>(null);
  return (
    <input
      type="text"
      inputMode="numeric"
      className="short-number"
      value={typed ?? value}
      aria-label={label}
      title={`-${limit} to ${limit}`}
      onChange={(event) => {
        setTyped(event.target.value);
        onChange(Number(event.target.value.replace("−", "-")));
      }}
      onBlur={() => setTyped(null)}
      onKeyDown={(event) => {
        const step = { ArrowUp: 1, ArrowDown: -1 }[event.key];
        if (step) {
          event.preventDefault();
          setTyped(null);
          onChange(value + step);
        }
      }}
    />
  );
}

/** Hue, saturation and lightness, previewed live on the canvas. */
export function AdjustDialog({
  sprite,
  draft,
  result,
  scope,
  selected,
  frames,
  onChange,
  onApply,
  onClose,
}: {
  sprite: Sprite;
  draft: AdjustDraft;
  result: EffectResult;
  /** The pixels it changes when it does not change the palette, in words. */
  scope: string;
  /** Whether those are a selection. */
  selected: boolean;
  /** The frames it changes when several are selected, such as "frames 2–5". */
  frames: string | null;
  onChange(draft: AdjustDraft): void;
  onApply(): void;
  onClose(): void;
}) {
  // Greys have no hue or saturation to change.
  const sliders = SLIDERS.filter(
    ({ key }) => sprite.colorMode !== "grayscale" || key === "lightness",
  );
  return (
    <Dialog title="Adjust colours" className="effect-dialog" onClose={onClose}>
      <form method="dialog" onSubmit={onApply}>
        {sliders.map(({ key, label, limit, unit }) => {
          const set = (value: number): void =>
            onChange({
              ...draft,
              [key]: Math.max(-limit, Math.min(limit, Math.round(value) || 0)),
            });
          return (
            <div className="field wide" key={key}>
              <span>{label}</span>
              <span className="opacity-row">
                <input
                  type="range"
                  min={-limit}
                  max={limit}
                  value={draft[key]}
                  aria-label={`${label} slider`}
                  onChange={(event) => set(event.target.valueAsNumber)}
                />
                <AmountInput
                  label={label}
                  limit={limit}
                  value={draft[key]}
                  onChange={set}
                />
                {unit}
              </span>
            </div>
          );
        })}
        {sprite.colorMode === "indexed" && (
          <fieldset className="presets">
            <legend>Change</legend>
            <button
              type="button"
              aria-pressed={draft.scope === "palette"}
              onClick={() => onChange({ ...draft, scope: "palette" })}
            >
              {selected ? "These colours everywhere" : "Whole palette"}
            </button>
            <button
              type="button"
              aria-pressed={draft.scope === "pixels"}
              onClick={() => onChange({ ...draft, scope: "pixels" })}
            >
              {selected
                ? "Only the selection"
                : `Only this layer${frames ? `, ${frames}` : " and frame"}`}
            </button>
          </fieldset>
        )}
        <p className="hint" role="status">
          {describe(draft, result, scope, selected)}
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
