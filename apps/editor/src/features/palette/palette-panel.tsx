import {
  COMPACT_ALPHABET,
  isDirectColor,
  type Palette,
  type Sprite,
} from "@motif/core";
import { useEffect, useRef, useState } from "react";
import type { DocumentClient } from "../session/document-client";
import { IconButton } from "../ui/icon-button";
import { Plus, SwatchBook } from "../ui/pixel-icons";
import { PaletteDialog } from "./palette-dialog";
import {
  colorHex,
  hexToDrawingColor,
  swatchColor,
  swatchIndexOf,
} from "./sprite-colors";

interface PalettePanelProps {
  client: DocumentClient;
  sprite: Sprite;
  palette: Palette;
  primary: number;
  secondary: number;
  /** A drawing colour: a palette index, or an RGBA word in rgb and grayscale sprites. */
  onPick(color: number, secondary: boolean): void;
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
      className="color-picker"
      type="color"
      aria-label={label}
      title={label}
      defaultValue={color}
    />
  );
}

/** Commits a typed hex colour on Enter or blur; anything that is not a colour is put back. */
function HexInput({
  color,
  onCommit,
}: {
  color: string;
  onCommit(color: string): void;
}) {
  return (
    <input
      key={color}
      className="hex-input"
      defaultValue={color}
      spellCheck={false}
      maxLength={9}
      aria-label="Hex colour"
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.currentTarget.blur();
        }
      }}
      onBlur={(event) => {
        const typed = event.currentTarget.value.trim();
        const next = typed.startsWith("#") ? typed : `#${typed}`;
        if (
          /^#([0-9a-f]{6}|[0-9a-f]{8})$/i.test(next) &&
          next.toLowerCase() !== color
        ) {
          onCommit(next.toLowerCase());
        } else {
          event.currentTarget.value = color;
        }
      }}
    />
  );
}

/**
 * "+" opens the colour picker and adds whatever colour is chosen there, so adding a colour
 * and choosing it are one step.
 */
function AddColorButton({
  startColor,
  onAdd,
}: {
  startColor: string;
  onAdd(color: string): void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const addRef = useRef(onAdd);
  addRef.current = onAdd;
  useEffect(() => {
    const input = inputRef.current;
    if (!input) {
      return;
    }
    const onChange = (): void => addRef.current(input.value);
    input.addEventListener("change", onChange);
    return () => input.removeEventListener("change", onChange);
  }, []);
  return (
    <>
      <IconButton
        icon={Plus}
        label="Add a new colour"
        size={14}
        className="compact"
        onClick={() => {
          const input = inputRef.current;
          if (!input) {
            return;
          }
          input.value = startColor;
          if (typeof input.showPicker === "function") {
            input.showPicker();
          } else {
            input.click();
          }
        }}
      />
      <input
        ref={inputRef}
        type="color"
        className="visually-hidden"
        tabIndex={-1}
        aria-hidden
      />
    </>
  );
}

/** A colour input only understands "#rrggbb". */
const opaque = (color: string): string => color.slice(0, 7);

export function PalettePanel({
  client,
  sprite,
  palette,
  primary,
  secondary,
  onPick,
}: PalettePanelProps) {
  const direct = isDirectColor(sprite.colorMode);
  const primaryIndex = swatchIndexOf(sprite, primary);
  const secondaryIndex = swatchIndexOf(sprite, secondary);
  const primaryColor = colorHex(sprite, primary) ?? "#00000000";
  const [dialogOpen, setDialogOpen] = useState(false);
  const recolor = (next: string): void =>
    client.submit(`Recolour ${primary}`, [
      { type: "set_palette_color", index: primary, color: next },
    ]);
  // In rgb and grayscale the editor sets the drawing colour itself, which needs no swatch.
  const setDrawingColor = (next: string): void =>
    onPick(hexToDrawingColor(sprite, next), false);
  return (
    <section className="panel palette">
      <header className="panel-header">
        <h2>{direct ? "Swatches" : "Palette"}</h2>
        <span className="panel-meta">
          {palette.colors.length - 1}{" "}
          {palette.colors.length === 2 ? "colour" : "colours"}
        </span>
        <IconButton
          icon={SwatchBook}
          label="Palettes: presets, open or save a palette file"
          size={14}
          className="compact"
          onClick={() => setDialogOpen(true)}
        />
        <AddColorButton
          startColor={primary === 0 ? "#ffffff" : opaque(primaryColor)}
          onAdd={(color) => {
            client.submit("Add colour", [
              { type: "add_palette_colors", colors: [color] },
            ]);
            onPick(
              direct ? hexToDrawingColor(sprite, color) : palette.colors.length,
              false,
            );
          }}
        />
      </header>
      <div className="swatches" role="listbox" aria-label="Palette colours">
        {palette.colors.map((color, index) => {
          const classes = [
            "swatch",
            index === 0 && "transparent",
            index === primaryIndex && "primary",
            index === secondaryIndex && "secondary",
          ];
          return (
            <button
              // biome-ignore lint/suspicious/noArrayIndexKey: palette indices are stable identities.
              key={index}
              type="button"
              role="option"
              aria-selected={index === primaryIndex}
              className={classes.filter(Boolean).join(" ")}
              style={index === 0 ? undefined : { background: color }}
              title={
                index === 0
                  ? "0 · transparent"
                  : `${index} · ${COMPACT_ALPHABET[index] ?? ""} · ${color}`
              }
              aria-label={
                index === 0 ? "Transparent" : `Colour ${index}, ${color}`
              }
              onClick={() => onPick(swatchColor(sprite, index), false)}
              onContextMenu={(event) => {
                event.preventDefault();
                onPick(swatchColor(sprite, index), true);
              }}
            />
          );
        })}
      </div>
      <p className="hint">
        {direct
          ? `${sprite.colorMode === "rgb" ? "RGB" : "Grayscale"}: pixels keep their own colour. Left click: primary. Right click: secondary.`
          : "Left click: primary. Right click: secondary."}
      </p>
      {direct ? (
        <div className="color-edit">
          <span className="color-index">Colour</span>
          <HexInput
            color={primary === 0 ? "#00000000" : primaryColor}
            onCommit={setDrawingColor}
          />
          <ColorInput
            key={primaryColor}
            label="Pick any drawing colour"
            color={primary === 0 ? "#ffffff" : opaque(primaryColor)}
            onCommit={setDrawingColor}
          />
        </div>
      ) : (
        primary !== 0 && (
          <div className="color-edit">
            <span className="color-index">#{primary}</span>
            <HexInput color={primaryColor} onCommit={recolor} />
            <ColorInput
              // Remounted when the colour changes elsewhere, so the picker shows the current one.
              key={`${primary}:${primaryColor}`}
              label={`Edit colour ${primary}`}
              color={opaque(primaryColor)}
              onCommit={recolor}
            />
          </div>
        )
      )}
      {dialogOpen && (
        <PaletteDialog
          client={client}
          sprite={sprite}
          onClose={() => setDialogOpen(false)}
        />
      )}
    </section>
  );
}
