import { type ColorMode, MAX_SPRITE_SIZE } from "@motif/core";
import type { Settings } from "@motif/session";
import { useState } from "react";
import type { NewSpriteOptions } from "../session/document-client";
import { Dialog, isValidSide, SizeField } from "../ui/dialog";
import { ColorModeSelect } from "./color-mode-select";

const PRESETS = [16, 24, 32, 48, 64, 128, 256];

interface NewSpriteDialogProps {
  /** Something has been drawn, so starting over loses it. */
  hasWork: boolean;
  defaults: Settings["defaults"];
  onCreate(options: NewSpriteOptions): void;
  onClose(): void;
}

export function NewSpriteDialog({
  hasWork,
  defaults,
  onCreate,
  onClose,
}: NewSpriteDialogProps) {
  const [name, setName] = useState("Untitled");
  const [width, setWidth] = useState(defaults.width);
  const [height, setHeight] = useState(defaults.height);
  const [keepPalette, setKeepPalette] = useState(defaults.keepPalette);
  const [colorMode, setColorMode] = useState<ColorMode>("indexed");
  const valid =
    isValidSide(width, MAX_SPRITE_SIZE) && isValidSide(height, MAX_SPRITE_SIZE);
  return (
    <Dialog title="New sprite" onClose={onClose}>
      <form
        method="dialog"
        onSubmit={(event) => {
          if (!valid) {
            event.preventDefault();
            return;
          }
          onCreate({
            name: name.trim() || undefined,
            width,
            height,
            keepPalette,
            ...(colorMode === "indexed" ? {} : { colorMode }),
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
        <fieldset className="presets">
          <legend>Size</legend>
          {PRESETS.map((size) => (
            <button
              key={size}
              type="button"
              aria-pressed={width === size && height === size}
              onClick={() => {
                setWidth(size);
                setHeight(size);
              }}
            >
              {size}×{size}
            </button>
          ))}
        </fieldset>
        <div className="size-row">
          <SizeField
            label="Width"
            value={width}
            max={MAX_SPRITE_SIZE}
            onChange={setWidth}
          />
          <SizeField
            label="Height"
            value={height}
            max={MAX_SPRITE_SIZE}
            onChange={setHeight}
          />
        </div>
        <div className="field wide">
          <span>Colour mode</span>
          <ColorModeSelect value={colorMode} onChange={setColorMode} />
        </div>
        <label className="check">
          <input
            type="checkbox"
            checked={keepPalette}
            onChange={(event) => setKeepPalette(event.target.checked)}
          />
          Keep the current palette
        </label>
        {hasWork && (
          <p className="warning">
            This replaces the current drawing and its history, for you and any
            connected agent. To keep the drawing, change the canvas size
            instead.
          </p>
        )}
        {!valid && (
          <p className="warning">
            Width and height go from 1 to {MAX_SPRITE_SIZE}.
          </p>
        )}
        <div className="dialog-actions">
          <button type="button" className="secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={!valid}>
            Create
          </button>
        </div>
      </form>
    </Dialog>
  );
}
