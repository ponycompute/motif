import {
  formatPaletteFile,
  highestIndexInUse,
  MAX_PALETTE_SIZE,
  PALETTE_FILE_EXTENSIONS,
  PALETTE_PRESETS,
  type PaletteFileFormat,
  paletteFormatOf,
  parsePaletteFile,
  type Sprite,
} from "@motif/core";
import { useRef, useState } from "react";
import type { DocumentClient } from "../session/document-client";
import { Dialog } from "../ui/dialog";

const FORMATS: { format: PaletteFileFormat; label: string }[] = [
  { format: "gpl", label: "GIMP (.gpl)" },
  { format: "pal", label: "JASC (.pal)" },
  { format: "hex", label: "Hex (.hex)" },
];

function download(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** The colours side by side, as one gradient with hard stops. */
function Strip({ colors }: { colors: readonly string[] }) {
  const shown = colors.slice(0, 64);
  const step = 100 / shown.length;
  const stops = shown
    .map(
      (color, index) =>
        `${color} ${(index * step).toFixed(3)}% ${((index + 1) * step).toFixed(3)}%`,
    )
    .join(", ");
  return (
    <span
      className="palette-strip"
      aria-hidden
      style={{ background: `linear-gradient(to right, ${stops})` }}
    />
  );
}

/** Loads a palette from a preset or a file, or saves this one to a file. */
export function PaletteDialog({
  client,
  sprite,
  onClose,
}: {
  client: DocumentClient;
  sprite: Sprite;
  onClose(): void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [loaded, setLoaded] = useState<{
    name: string;
    colors: string[];
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const current = sprite.palette.colors.slice(1);
  const used = highestIndexInUse(sprite);

  const apply = (
    name: string,
    colors: string[],
    mode: "replace" | "append",
  ) => {
    if (mode === "replace") {
      client.submit(`Load palette ${name}`, [{ type: "set_palette", colors }]);
    } else {
      client.submit(`Add ${name} colours`, [
        { type: "add_palette_colors", colors },
      ]);
    }
    onClose();
  };

  const choices = (name: string, colors: string[]) => {
    const tooShort = colors.length < used;
    const tooMany = current.length + colors.length > MAX_PALETTE_SIZE - 1;
    return (
      <span className="palette-choice-actions">
        <button
          type="button"
          className="small-button"
          disabled={tooShort}
          title={
            tooShort
              ? `Pixels use colour ${used}; this palette has ${colors.length}.`
              : "Use these colours as the palette; pixels keep their slot numbers"
          }
          onClick={() => apply(name, colors, "replace")}
        >
          Replace
        </button>
        <button
          type="button"
          className="small-button"
          disabled={tooMany}
          title={
            tooMany
              ? `A palette holds at most ${MAX_PALETTE_SIZE - 1} colours.`
              : "Add these colours after the current ones"
          }
          onClick={() => apply(name, colors, "append")}
        >
          Add
        </button>
      </span>
    );
  };

  return (
    <Dialog title="Palettes" className="palette-dialog" onClose={onClose}>
      <p className="dialog-note">
        Replacing keeps every pixel on its slot number, so the drawing takes the
        new colours. A palette shorter than {used} colours can't replace this
        one, because pixels use slot {used}.
      </p>
      <h3>Presets</h3>
      <ul className="palette-choices">
        {PALETTE_PRESETS.map((preset) => (
          <li key={preset.name}>
            <span className="palette-choice-name">
              {preset.name}
              <Strip colors={preset.colors} />
            </span>
            {choices(preset.name, preset.colors)}
          </li>
        ))}
      </ul>
      <h3>File</h3>
      <div className="palette-file-row">
        <button
          type="button"
          className="small-button"
          onClick={() => fileRef.current?.click()}
        >
          Open palette file…
        </button>
        <input
          ref={fileRef}
          type="file"
          accept={Object.values(PALETTE_FILE_EXTENSIONS).join(",")}
          className="visually-hidden"
          tabIndex={-1}
          onChange={async (event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (!file) {
              return;
            }
            const format = paletteFormatOf(file.name);
            try {
              if (!format) {
                throw new Error("Open a .gpl, .pal or .hex file.");
              }
              const colors = parsePaletteFile(await file.text(), format);
              if (colors.length > MAX_PALETTE_SIZE - 1) {
                throw new Error(
                  `${file.name} has ${colors.length} colours; a palette holds at most ${MAX_PALETTE_SIZE - 1}.`,
                );
              }
              setLoaded({ name: file.name, colors });
              setError(null);
            } catch (caught) {
              setLoaded(null);
              setError(
                caught instanceof Error ? caught.message : String(caught),
              );
            }
          }}
        />
        <span className="palette-save">
          Save as
          {FORMATS.map(({ format, label }) => (
            <button
              key={format}
              type="button"
              className="small-button"
              onClick={() =>
                download(
                  `${sprite.name}${PALETTE_FILE_EXTENSIONS[format]}`,
                  formatPaletteFile(current, format, sprite.name),
                )
              }
            >
              {label}
            </button>
          ))}
        </span>
      </div>
      {error && <p className="warning">{error}</p>}
      {loaded && (
        <ul className="palette-choices">
          <li>
            <span className="palette-choice-name">
              {loaded.name} · {loaded.colors.length} colours
              <Strip colors={loaded.colors} />
            </span>
            {choices(loaded.name, loaded.colors)}
          </li>
        </ul>
      )}
      <div className="dialog-actions">
        <button type="button" className="secondary" onClick={onClose}>
          Close
        </button>
      </div>
    </Dialog>
  );
}
