import type { Palette } from "@motif/core";
import { ArrowLeftRight } from "lucide-react";
import { TOOLS, type Tool } from "./tools";

interface ToolRailProps {
  tool: Tool;
  onToolChange(tool: Tool): void;
  palette: Palette | null;
  primary: number;
  secondary: number;
  onSwap(): void;
}

function ColorChip({
  palette,
  index,
  className,
  label,
}: {
  palette: Palette | null;
  index: number;
  className: string;
  label: string;
}) {
  const color = palette?.colors[index];
  const transparent = index === 0 || !color;
  return (
    <span
      className={transparent ? `${className} transparent` : className}
      style={transparent ? undefined : { background: color }}
      title={`${label}: ${transparent ? "transparent" : `${index} · ${color}`}`}
    />
  );
}

/** The tools down the left edge, with the two drawing colours under them. */
export function ToolRail({
  tool,
  onToolChange,
  palette,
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
          palette={palette}
          index={secondary}
          className="chip secondary"
          label="Secondary"
        />
        <ColorChip
          palette={palette}
          index={primary}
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
