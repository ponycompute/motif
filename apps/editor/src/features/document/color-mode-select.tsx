import type { ColorMode } from "@motif/core";

export const COLOR_MODE_LABELS: Record<ColorMode, string> = {
  indexed: "Indexed",
  rgb: "RGB",
  grayscale: "Grayscale",
};

const COLOR_MODE_HINTS: Record<ColorMode, string> = {
  indexed: "Indexed: every pixel is a palette colour (at most 255)",
  rgb: "RGB: every pixel keeps its own colour; the palette is swatches",
  grayscale: "Grayscale: like RGB, in greys only",
};

/** Indexed, RGB or grayscale. */
export function ColorModeSelect({
  value,
  onChange,
  className,
  label = "Colour mode",
}: {
  value: ColorMode;
  onChange(mode: ColorMode): void;
  className?: string;
  label?: string;
}) {
  return (
    <select
      className={className}
      value={value}
      aria-label={label}
      title={COLOR_MODE_HINTS[value]}
      onChange={(event) => onChange(event.target.value as ColorMode)}
    >
      {(Object.keys(COLOR_MODE_LABELS) as ColorMode[]).map((mode) => (
        <option key={mode} value={mode} title={COLOR_MODE_HINTS[mode]}>
          {COLOR_MODE_LABELS[mode]}
        </option>
      ))}
    </select>
  );
}
