import { MAX_SPRITE_SIZE } from "@motif/core";
import type { SheetSlicing } from "@motif/session";
import { useState } from "react";
import { Dialog, isValidSide, SizeField } from "../ui/dialog";
import { guessFrameSize } from "./png-size";

interface OpenImageDialogProps {
  name: string;
  width: number;
  height: number;
  /** Something has been drawn, so opening the image loses it. */
  hasWork: boolean;
  /** `sheet` is undefined to open the image as it is. */
  onOpen(sheet: SheetSlicing | undefined): void;
  onClose(): void;
}

/** Asks whether a PNG is one image or a sheet of frames, and if a sheet, how big a frame is. */
export function OpenImageDialog({
  name,
  width,
  height,
  hasWork,
  onOpen,
  onClose,
}: OpenImageDialogProps) {
  // An image larger than a sprite can be is only openable as a sheet.
  const fitsAsOne = width <= MAX_SPRITE_SIZE && height <= MAX_SPRITE_SIZE;
  const guess = guessFrameSize(width, height, MAX_SPRITE_SIZE);
  const [asSheet, setAsSheet] = useState(!fitsAsOne);
  const [frameWidth, setFrameWidth] = useState(guess.frameWidth);
  const [frameHeight, setFrameHeight] = useState(guess.frameHeight);

  const columns = Math.floor(width / frameWidth);
  const rows = Math.floor(height / frameHeight);
  const sizeValid =
    isValidSide(frameWidth, MAX_SPRITE_SIZE) &&
    isValidSide(frameHeight, MAX_SPRITE_SIZE) &&
    columns >= 1 &&
    rows >= 1;
  const valid = asSheet ? sizeValid : fitsAsOne;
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
          onOpen(asSheet ? { frameWidth, frameHeight } : undefined);
        }}
      >
        <p className="dialog-note">
          The image is {width}×{height} px.
        </p>
        <fieldset className="presets">
          <legend>Open as</legend>
          <button
            type="button"
            aria-pressed={!asSheet}
            disabled={!fitsAsOne}
            onClick={() => setAsSheet(false)}
          >
            One image
          </button>
          <button
            type="button"
            aria-pressed={asSheet}
            onClick={() => setAsSheet(true)}
          >
            Sprite sheet
          </button>
        </fieldset>
        {asSheet && (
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
        {!fitsAsOne && (
          <p className="dialog-note">
            A sprite is at most {MAX_SPRITE_SIZE}×{MAX_SPRITE_SIZE} px, so an
            image this large opens only as a sheet.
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
