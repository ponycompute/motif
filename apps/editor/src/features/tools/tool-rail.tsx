import { ArrowLeftRight } from "lucide-react";
import {
  type ColorSpace,
  colorHex,
  colorLabel,
} from "../palette/sprite-colors";
import { TOOLS, type Tool } from "./tools";

interface ToolRailProps {
  tool: Tool;
  onToolChange(tool: Tool): void;
  colors: ColorSpace | null;
  primary: number;
  secondary: number;
  onSwap(): void;
}

function ColorChip({
  colors,
  value,
  className,
  label,
}: {
  colors: ColorSpace | null;
  value: number;
  className: string;
  label: string;
}) {
  const color = colors ? colorHex(colors, value) : null;
  return (
    <span
      className={color ? className : `${className} transparent`}
      style={color ? { background: color } : undefined}
      title={`${label}: ${colors && color ? colorLabel(colors, value) : "transparent"}`}
    />
  );
}

/** The tools down the left edge, with the two drawing colours under them. */
export function ToolRail({
  tool,
  onToolChange,
  colors,
  primary,
  secondary,
  onSwap,
}: ToolRailProps) {
  return (
    <nav className="tool-rail" aria-label="Tools">
      {TOOLS.map(({ id, label, key, icon: Icon, hint }) => (
        <button
          key={id}
          type="button"
          className="tool"
          aria-label={label}
          aria-pressed={tool === id}
          title={`${label} (${key})\n${hint}`}
          onClick={() => onToolChange(id)}
        >
          <Icon size={18} strokeWidth={1.75} aria-hidden />
        </button>
      ))}
      <div className="rail-colors">
        <ColorChip
          colors={colors}
          value={secondary}
          className="chip secondary"
          label="Secondary"
        />
        <ColorChip
          colors={colors}
          value={primary}
          className="chip primary"
          label="Primary"
        />
        <button
          type="button"
          className="swap"
          aria-label="Swap colours"
          title="Swap primary and secondary (X)"
          onClick={onSwap}
        >
          <ArrowLeftRight size={11} aria-hidden />
        </button>
      </div>
    </nav>
  );
}
