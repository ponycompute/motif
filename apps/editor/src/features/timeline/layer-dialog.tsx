import { BLEND_MODES, type BlendMode, type Layer } from "@motif/core";
import { useState } from "react";
import { Dialog } from "../ui/dialog";

/** How each blend mode is named in the menu. */
export const BLEND_MODE_LABELS: Record<BlendMode, string> = {
  normal: "Normal",
  multiply: "Multiply",
  screen: "Screen",
  overlay: "Overlay",
  darken: "Darken",
  lighten: "Lighten",
  color_dodge: "Color dodge",
  color_burn: "Color burn",
  hard_light: "Hard light",
  soft_light: "Soft light",
  difference: "Difference",
  exclusion: "Exclusion",
  hue: "Hue",
  saturation: "Saturation",
  color: "Color",
  luminosity: "Luminosity",
  addition: "Addition",
  subtract: "Subtract",
  divide: "Divide",
};

export interface LayerChange {
  name: string;
  opacity: number;
  blendMode: BlendMode;
  reference: boolean;
}

/** A layer's or group's name, opacity and blend mode. */
export function LayerDialog({
  layer,
  onSave,
  onClose,
}: {
  layer: Layer;
  onSave(change: LayerChange): void;
  onClose(): void;
}) {
  const [name, setName] = useState(layer.name);
  const [opacity, setOpacity] = useState(Math.round(layer.opacity * 100));
  const [blendMode, setBlendMode] = useState<BlendMode>(
    layer.blendMode ?? "normal",
  );
  const [reference, setReference] = useState(layer.reference === true);
  const trimmed = name.trim();
  const valid = trimmed.length > 0 && trimmed.length <= 80;
  const kind = layer.group ? "Group" : "Layer";

  return (
    <Dialog title={`${kind} "${layer.name}"`} onClose={onClose}>
      <form
        method="dialog"
        onSubmit={(event) => {
          if (!valid) {
            event.preventDefault();
            return;
          }
          onSave({
            name: trimmed,
            opacity: opacity / 100,
            blendMode,
            reference,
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
        <label className="field wide">
          <span>Opacity</span>
          <span className="opacity-row">
            <input
              type="range"
              min={0}
              max={100}
              value={opacity}
              aria-label="Opacity"
              onChange={(event) => setOpacity(Number(event.target.value))}
            />
            <output>{opacity}%</output>
          </span>
        </label>
        <label className="field wide">
          <span>Blend mode</span>
          <select
            value={blendMode}
            onChange={(event) => setBlendMode(event.target.value as BlendMode)}
          >
            {BLEND_MODES.map((mode) => (
              <option key={mode} value={mode}>
                {BLEND_MODE_LABELS[mode]}
              </option>
            ))}
          </select>
        </label>
        {!layer.group && layer.tileset === undefined && (
          <label className="check">
            <input
              type="checkbox"
              checked={reference}
              onChange={(event) => setReference(event.target.checked)}
            />
            Reference layer: shown here, left out of exports
          </label>
        )}
        {layer.group && (
          <p className="hint">
            A group's visibility and opacity apply to everything in it.{" "}
            {layer.isolated
              ? "Its layers are combined first, then blended as one picture."
              : "With Normal at full opacity its layers blend straight onto what is below; otherwise they are combined first and blended as one picture."}
          </p>
        )}
        <div className="dialog-actions">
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
