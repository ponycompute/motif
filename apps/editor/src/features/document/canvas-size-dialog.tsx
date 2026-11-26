import {
  anchorOffset,
  CANVAS_ANCHORS,
  type CanvasAnchor,
  MAX_SPRITE_SIZE,
} from "@motif/core";
import { useState } from "react";
import { Dialog, isValidSide, SizeField } from "../ui/dialog";

interface CanvasSizeDialogProps {
  width: number;
  height: number;
  onResize(size: { width: number; height: number; anchor: CanvasAnchor }): void;
  onClose(): void;
}

const ARROWS: Record<CanvasAnchor, string> = {
  "top-left": "↖",
  top: "↑",
  "top-right": "↗",
  left: "←",
  center: "•",
  right: "→",
  "bottom-left": "↙",
  bottom: "↓",
  "bottom-right": "↘",
};

function describeChange(from: number, to: number, axis: string): string | null {
  if (to === from) {
    return null;
  }
  return to > from
    ? `${to - from} px ${axis} added`
    : `${from - to} px ${axis} cut off`;
}

/** Resizes the canvas, keeping the drawing where the chosen anchor puts it. */
export function CanvasSizeDialog({
  width: currentWidth,
  height: currentHeight,
  onResize,
  onClose,
}: CanvasSizeDialogProps) {
  const [width, setWidth] = useState(currentWidth);
  const [height, setHeight] = useState(currentHeight);
  const [anchor, setAnchor] = useState<CanvasAnchor>("center");
  const valid =
    isValidSide(width, MAX_SPRITE_SIZE) && isValidSide(height, MAX_SPRITE_SIZE);
  const changed = width !== currentWidth || height !== currentHeight;
  const changes = valid
    ? [
        describeChange(currentWidth, width, "across"),
        describeChange(currentHeight, height, "down"),
      ].filter(Boolean)
    : [];
  const crops = valid && (width < currentWidth || height < currentHeight);

  // A small picture of where the old canvas lands in the new one.
  const scale = valid
    ? 96 / Math.max(width, height, currentWidth, currentHeight)
    : 0;
  const offset = valid
    ? anchorOffset(
        anchor,
        { width: currentWidth, height: currentHeight },
        { width, height },
      )
    : { x: 0, y: 0 };

  return (
    <Dialog title="Canvas size" onClose={onClose}>
      <form
        method="dialog"
        onSubmit={(event) => {
          if (!valid || !changed) {
            event.preventDefault();
            return;
          }
          onResize({ width, height, anchor });
        }}
      >
        <p className="dialog-note">
          Now {currentWidth}×{currentHeight}. Every layer and frame is resized;
          the drawing is kept.
        </p>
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
        <div className="anchor-row">
          <fieldset className="anchor-grid">
            <legend>Anchor</legend>
            {CANVAS_ANCHORS.map((each) => (
              <button
                key={each}
                type="button"
                aria-pressed={anchor === each}
                aria-label={`Anchor ${each}`}
                title={`Keep the drawing at the ${each.replace("-", " ")}`}
                onClick={() => setAnchor(each)}
              >
                {ARROWS[each]}
              </button>
            ))}
          </fieldset>
          <div className="resize-preview" aria-hidden>
            {valid && (
              <div
                className="resize-new"
                style={{ width: width * scale, height: height * scale }}
              >
                <div
                  className="resize-old"
                  style={{
                    left: offset.x * scale,
                    top: offset.y * scale,
                    width: currentWidth * scale,
                    height: currentHeight * scale,
                  }}
                />
              </div>
            )}
          </div>
        </div>
        {changes.length > 0 && (
          <p className="dialog-note">{changes.join(", ")}.</p>
        )}
        {crops && (
          <p className="warning">
            Pixels outside the new size are cut off. Undo brings them back.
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
          <button
            type="submit"
            className="primary"
            disabled={!valid || !changed}
          >
            Resize
          </button>
        </div>
      </form>
    </Dialog>
  );
}
