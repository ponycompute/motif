import type { Transform } from "../selection/floating";
import { MOD, SHIFT_MOD } from "../settings/shortcuts";
import { IconButton } from "../ui/icon-button";
import {
  Circle,
  Droplet,
  FlipHorizontal2,
  FlipVertical2,
  Minus,
  Outline,
  Plus,
  RotateCcw,
  RotateCw,
  Scaling,
  Square,
} from "../ui/pixel-icons";
import { scrollSideways } from "../ui/wheel-scroll";
import {
  type BrushOptions,
  clampBrushSize,
  MAX_BRUSH_SIZE,
  MIN_BRUSH_SIZE,
} from "./brush";
import type { DitherLevel } from "./ink";
import { isSelectTool, type Tool } from "./tools";

interface ToolOptionsProps {
  tool: Tool;
  brush: BrushOptions;
  onBrushChange(change: Partial<BrushOptions>): void;
  /** What a flip or rotation applies to, for the buttons' titles. */
  transformScope: "floating" | "selection" | "layer";
  onTransform(transform: Transform): void;
  /** Opens rotation by any angle and scaling. */
  onRotateScale(): void;
  /** Open the dialogs for an outline, and for hue, saturation and lightness. */
  onOutline(): void;
  onAdjustColors(): void;
  onInvertSelection(): void;
}

const BRUSH_TOOLS: readonly Tool[] = [
  "pencil",
  "eraser",
  "line",
  "rect",
  "ellipse",
];

function Toggle({
  label,
  title,
  pressed,
  onChange,
}: {
  label: string;
  title: string;
  pressed: boolean;
  onChange(pressed: boolean): void;
}) {
  return (
    <button
      type="button"
      className="option-toggle"
      aria-pressed={pressed}
      title={title}
      onClick={() => onChange(!pressed)}
    >
      {label}
    </button>
  );
}

/** The bar over the canvas: the brush, mirrors, and flips and rotations. */
export function ToolOptions({
  tool,
  brush,
  onBrushChange,
  transformScope,
  onTransform,
  onRotateScale,
  onOutline,
  onAdjustColors,
  onInvertSelection,
}: ToolOptionsProps) {
  const usesBrush = BRUSH_TOOLS.includes(tool);
  const freehand = tool === "pencil" || tool === "eraser";
  const shape = tool === "rect" || tool === "ellipse";
  const inks = usesBrush && tool !== "eraser";
  const dithers = (inks && brush.ink === "simple") || tool === "fill";
  const scope =
    transformScope === "floating"
      ? "the floating pixels"
      : transformScope === "selection"
        ? "the selection"
        : "the whole layer in this frame";

  return (
    <div
      className="tool-options"
      role="toolbar"
      aria-label="Tool options"
      onWheel={scrollSideways}
    >
      {isSelectTool(tool) && (
        <div className="option-group">
          <button
            type="button"
            className="option-toggle"
            title={`Select everything that is not selected, and nothing that is (${SHIFT_MOD}I)`}
            onClick={onInvertSelection}
          >
            Invert selection
          </button>
        </div>
      )}
      {usesBrush && (
        <div className="option-group">
          <span className="option-label">Size</span>
          <IconButton
            icon={Minus}
            label="Smaller brush"
            shortcut="["
            onClick={() =>
              onBrushChange({ size: clampBrushSize(brush.size - 1) })
            }
          />
          <input
            className="brush-size"
            type="number"
            aria-label="Brush size in pixels"
            min={MIN_BRUSH_SIZE}
            max={MAX_BRUSH_SIZE}
            value={brush.size}
            onChange={(event) =>
              onBrushChange({
                size: clampBrushSize(Number(event.target.value)),
              })
            }
          />
          <IconButton
            icon={Plus}
            label="Bigger brush"
            shortcut="]"
            onClick={() =>
              onBrushChange({ size: clampBrushSize(brush.size + 1) })
            }
          />
          <IconButton
            icon={Square}
            label="Square brush"
            pressed={brush.shape === "square"}
            onClick={() => onBrushChange({ shape: "square" })}
          />
          <IconButton
            icon={Circle}
            label="Round brush"
            pressed={brush.shape === "circle"}
            onClick={() => onBrushChange({ shape: "circle" })}
          />
        </div>
      )}
      {freehand && (
        <div className="option-group">
          <Toggle
            label="Pixel perfect"
            title="Drop the doubled corner pixels of freehand lines. Works with a 1-pixel brush."
            pressed={brush.pixelPerfect}
            onChange={(pixelPerfect) => onBrushChange({ pixelPerfect })}
          />
        </div>
      )}
      {shape && (
        <div className="option-group">
          <Toggle
            label="Fill"
            title="Draw solid shapes instead of outlines"
            pressed={brush.filled}
            onChange={(filled) => onBrushChange({ filled })}
          />
        </div>
      )}
      {usesBrush && (
        <div className="option-group">
          <span className="option-label">Mirror</span>
          <Toggle
            label="↔"
            title="Mirror strokes left and right, across the canvas's vertical centre line"
            pressed={brush.mirrorX}
            onChange={(mirrorX) => onBrushChange({ mirrorX })}
          />
          <Toggle
            label="↕"
            title="Mirror strokes top and bottom, across the canvas's horizontal centre line"
            pressed={brush.mirrorY}
            onChange={(mirrorY) => onBrushChange({ mirrorY })}
          />
        </div>
      )}
      {inks && (
        <div className="option-group">
          <Toggle
            label="Shade"
            title="Shading ink: each pixel steps one palette colour from primary toward secondary (right click steps back). Colours outside that run are left alone."
            pressed={brush.ink === "shade"}
            onChange={(shade) =>
              onBrushChange({ ink: shade ? "shade" : "simple" })
            }
          />
        </div>
      )}
      {dithers && (
        <div className="option-group">
          <label className="option-label" htmlFor="dither-level">
            Dither
          </label>
          <select
            id="dither-level"
            className="option-select"
            title="Paint in an ordered pattern, with the other colour in the gaps (none if it is transparent)"
            value={brush.dither}
            onChange={(event) =>
              onBrushChange({ dither: event.target.value as DitherLevel })
            }
          >
            <option value="none">Off</option>
            <option value="25">25%</option>
            <option value="50">50%</option>
            <option value="75">75%</option>
          </select>
        </div>
      )}
      <div className="option-group transform-group">
        <IconButton
          icon={FlipHorizontal2}
          label={`Flip ${scope} horizontally`}
          shortcut="⇧H"
          onClick={() => onTransform("flip_horizontal")}
        />
        <IconButton
          icon={FlipVertical2}
          label={`Flip ${scope} vertically`}
          shortcut="⇧V"
          onClick={() => onTransform("flip_vertical")}
        />
        <IconButton
          icon={RotateCcw}
          label={`Rotate ${scope} 90° counter-clockwise`}
          onClick={() => onTransform("rotate_ccw")}
        />
        <IconButton
          icon={RotateCw}
          label={`Rotate ${scope} 90° clockwise`}
          shortcut="⇧R"
          onClick={() => onTransform("rotate_cw")}
        />
        <IconButton
          icon={Scaling}
          label={`Rotate and scale ${scope}: any angle, any size`}
          shortcut="⇧T"
          onClick={onRotateScale}
        />
        <IconButton
          icon={Outline}
          label={`Outline ${scope}`}
          shortcut="⇧O"
          onClick={onOutline}
        />
        <IconButton
          icon={Droplet}
          label="Adjust hue, saturation and lightness"
          shortcut={`${MOD}U`}
          onClick={onAdjustColors}
        />
      </div>
    </div>
  );
}
