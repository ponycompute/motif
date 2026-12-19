import { MAX_SPRITE_SIZE } from "@motif/core";
import type { GridRestoreChoice, SheetSlicing } from "@motif/session";
import { useState } from "react";
import { Dialog, isValidSide, SizeField } from "../ui/dialog";
import { guessFrameSize } from "./png-size";

interface OpenImageDialogProps {
  name: string;
  width: number;
  height: number;
  /** A GIF or animated PNG: its frames come from the file, so it is never cut as a sheet. */
  animated: boolean;
  /** Something has been drawn, so opening the image loses it. */
  hasWork: boolean;
  /**
   * `sheet` cuts the image into frames; `restore` brings pixel art drawn larger back to one
   * pixel per art pixel. Neither opens the image as it is.
   */
  onOpen(sheet: SheetSlicing | undefined, restore?: GridRestoreChoice): void;
  onClose(): void;
}

type OpenAs = "image" | "sheet" | "restore";

/**
 * Asks whether a PNG is one image, a sheet of frames (and how big a frame is), or pixel art drawn
 * larger than its pixels, such as an AI-generated image, to restore to its true resolution. An
 * animation (a GIF or animated PNG) opens as it is or restored, its frames sharing one grid.
 */
export function OpenImageDialog({
  name,
  width,
  height,
  animated,
  hasWork,
  onOpen,
  onClose,
}: OpenImageDialogProps) {
  // An image larger than a sprite can be is only openable as a sheet.
  const fitsAsOne = width <= MAX_SPRITE_SIZE && height <= MAX_SPRITE_SIZE;
  const guess = guessFrameSize(width, height, MAX_SPRITE_SIZE);
  const [openAs, setOpenAs] = useState<OpenAs>(
    fitsAsOne ? "image" : animated ? "restore" : "sheet",
  );
  const asSheet = openAs === "sheet";
  const [clearBackground, setClearBackground] = useState(true);
  const [pixelSizeText, setPixelSizeText] = useState("");
  /** Restoring a sheet of frames, which then share one grid and palette. */
  const [restoreSheetChoice, setRestoreSheet] = useState(false);
  const restoreSheet = restoreSheetChoice && !animated;
  const pixelSize =
    pixelSizeText.trim() === "" ? undefined : Number(pixelSizeText);
  const pixelSizeValid =
    pixelSize === undefined ||
    (Number.isFinite(pixelSize) &&
      pixelSize >= 1 &&
      pixelSize <= Math.min(width, height));
  const [frameWidth, setFrameWidth] = useState(guess.frameWidth);
  const [frameHeight, setFrameHeight] = useState(guess.frameHeight);

  const columns = Math.floor(width / frameWidth);
  const rows = Math.floor(height / frameHeight);
  const sizeValid =
    isValidSide(frameWidth, MAX_SPRITE_SIZE) &&
    isValidSide(frameHeight, MAX_SPRITE_SIZE) &&
    columns >= 1 &&
    rows >= 1;
  const valid =
    openAs === "sheet"
      ? sizeValid
      : openAs === "restore"
        ? pixelSizeValid && (!restoreSheet || sizeValid)
        : fitsAsOne;
  const leftOver = width % frameWidth !== 0 || height % frameHeight !== 0;

  return (
    <Dialog title={`Open ${name}`} onClose={onClose}>
      <form
        method="dialog"
        onSubmit={(event) => {
          if (!valid) {
            event.preventDefault();
            return;
          }
          if (openAs === "restore") {
            onOpen(restoreSheet ? { frameWidth, frameHeight } : undefined, {
              transparentBackground: clearBackground,
              ...(pixelSize === undefined ? {} : { pixelSize }),
            });
          } else {
            onOpen(asSheet ? { frameWidth, frameHeight } : undefined);
          }
        }}
      >
        <p className="dialog-note">
          {animated ? "The animation" : "The image"} is {width}×{height} px.
        </p>
        <fieldset className="presets">
          <legend>Open as</legend>
          <button
            type="button"
            aria-pressed={openAs === "image"}
            disabled={!fitsAsOne}
            onClick={() => setOpenAs("image")}
          >
            {animated ? "As it is" : "One image"}
          </button>
          {!animated && (
            <button
              type="button"
              aria-pressed={asSheet}
              onClick={() => setOpenAs("sheet")}
            >
              Sprite sheet
            </button>
          )}
          <button
            type="button"
            aria-pressed={openAs === "restore"}
            onClick={() => setOpenAs("restore")}
            title="For an AI-generated or upscaled image of pixel art: find its pixel grid and open it at one pixel per art pixel."
          >
            {animated ? "AI animation" : "AI image"}
          </button>
        </fieldset>
        {openAs === "restore" && (
          <>
            <p className="dialog-note">
              Motif finds the pixel grid, gives each cell one colour and merges
              noisy shades,{" "}
              {restoreSheet || animated
                ? "with one grid and palette for every frame."
                : "then trims empty edges."}
            </p>
            <label className="check">
              <input
                type="checkbox"
                checked={clearBackground}
                onChange={(event) => setClearBackground(event.target.checked)}
              />
              Make the background transparent (a solid colour, or a painted
              checkerboard)
            </label>
            {!animated && (
              <label className="check">
                <input
                  type="checkbox"
                  checked={restoreSheet}
                  onChange={(event) => setRestoreSheet(event.target.checked)}
                />
                It is a sheet of animation frames
              </label>
            )}
            <label className="field">
              <span>Pixel size</span>
              <input
                type="number"
                min={1}
                step="any"
                placeholder="Find it"
                value={pixelSizeText}
                onChange={(event) => setPixelSizeText(event.target.value)}
              />
              <span className="unit">px</span>
            </label>
            {!pixelSizeValid && (
              <p className="warning">
                A pixel size is screen pixels per art pixel, from 1 to the size
                of the image. Leave it empty to find it.
              </p>
            )}
          </>
        )}
        {(asSheet || (openAs === "restore" && restoreSheet)) && (
          <>
            <div className="size-row">
              <SizeField
                label="Frame width"
                value={frameWidth}
                max={Math.min(width, MAX_SPRITE_SIZE)}
                onChange={setFrameWidth}
              />
              <SizeField
                label="Frame height"
                value={frameHeight}
                max={Math.min(height, MAX_SPRITE_SIZE)}
                onChange={setFrameHeight}
              />
            </div>
            {sizeValid ? (
              <p className="dialog-note">
                {columns * rows === 1
                  ? "1 frame."
                  : `${columns * rows} frames, ${columns} across and ${rows} down.`}{" "}
                Empty cells at the end are left out.
                {leftOver &&
                  " The image is not a whole number of frames, so its right or bottom edge is left out."}
              </p>
            ) : (
              <p className="warning">
                A frame is from 1 px to the size of the image, and at most{" "}
                {MAX_SPRITE_SIZE} px a side.
              </p>
            )}
          </>
        )}
        {!fitsAsOne && openAs !== "restore" && (
          <p className="dialog-note">
            A sprite is at most {MAX_SPRITE_SIZE}×{MAX_SPRITE_SIZE} px, so{" "}
            {animated
              ? "an animation this large opens only as an AI animation."
              : "an image this large opens only as a sheet."}
          </p>
        )}
        {hasWork && (
          <p className="warning">
            This replaces the current drawing and its history, for you and any
            connected agent.
          </p>
        )}
        <div className="dialog-actions">
          <button type="button" className="secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={!valid}>
            Open
          </button>
        </div>
      </form>
    </Dialog>
  );
}
