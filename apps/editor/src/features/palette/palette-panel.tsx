import { COMPACT_ALPHABET, type Palette } from "@motif/core";
import { useEffect, useRef } from "react";
import type { DocumentClient } from "../session/document-client";

interface PalettePanelProps {
  client: DocumentClient;
  palette: Palette;
  selected: number;
  onSelect(index: number): void;
}

interface ColorInputProps {
  label: string;
  color: string;
  onCommit(color: string): void;
}

/**
 * A colour picker that reports once, when the user settles on a colour. The browser's
 * "change" event does that; React's onChange would fire for every movement in the picker
 * and turn one recolour into hundreds of history steps.
 */
function ColorInput({ label, color, onCommit }: ColorInputProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const commitRef = useRef(onCommit);
  commitRef.current = onCommit;
  useEffect(() => {
    const input = inputRef.current;
    if (!input) {
      return;
    }
    const onChange = (): void => {
      if (input.value !== color) {
        commitRef.current(input.value);
      }
    };
    input.addEventListener("change", onChange);
    return () => input.removeEventListener("change", onChange);
  }, [color]);
  return (
    <input
      ref={inputRef}
      id="palette-color"
      type="color"
      aria-label={label}
      defaultValue={color}
    />
  );
}

/** A colour input only understands "#rrggbb". */
const opaque = (color: string): string => color.slice(0, 7);

export function PalettePanel({
  client,
  palette,
  selected,
  onSelect,
}: PalettePanelProps) {
  const selectedColor = palette.colors[selected] ?? "#000000";
  return (
    <section className="panel">
      <div className="panel-header">
        <h2>Palette</h2>
        <button
          type="button"
          title="Add a colour to the end of the palette"
          onClick={() => {
            client.submit("Add colour", [
              { type: "add_palette_colors", colors: [opaque(selectedColor)] },
            ]);
            onSelect(palette.colors.length);
          }}
        >
          Add
        </button>
      </div>
      <div className="swatches">
        {palette.colors.slice(1).map((color, offset) => {
          const index = offset + 1;
          return (
            <button
              key={index}
              type="button"
              className={index === selected ? "swatch selected" : "swatch"}
              style={{ background: color }}
              title={`${index} · ${COMPACT_ALPHABET[index] ?? ""} · ${color}`}
              aria-label={`Colour ${index}, ${color}`}
              aria-pressed={index === selected}
              onClick={() => onSelect(index)}
            />
          );
        })}
      </div>
      <label className="color-edit" htmlFor="palette-color">
        <span>
          Index {selected} · {selectedColor}
        </span>
        <ColorInput
          // Remounted when the colour changes elsewhere, so the picker shows the current one.
          key={`${selected}:${selectedColor}`}
          label={`Change colour ${selected}`}
          color={opaque(selectedColor)}
          onCommit={(next) =>
            client.submit(`Recolour ${selected}`, [
              { type: "set_palette_color", index: selected, color: next },
            ])
          }
        />
      </label>
    </section>
  );
}
