import type { PixelIcon } from "./pixel-icons";

interface IconButtonProps {
  icon: PixelIcon;
  /** Shown as the tooltip and read by screen readers. */
  label: string;
  shortcut?: string;
  pressed?: boolean;
  disabled?: boolean;
  className?: string;
  onClick(): void;
}

export function IconButton({
  icon: Icon,
  label,
  shortcut,
  pressed,
  disabled,
  className,
  onClick,
}: IconButtonProps) {
  return (
    <button
      type="button"
      className={className ? `icon-button ${className}` : "icon-button"}
      aria-label={label}
      aria-pressed={pressed}
      title={shortcut ? `${label} (${shortcut})` : label}
      disabled={disabled}
      onClick={onClick}
    >
      <Icon size={18} aria-hidden />
    </button>
  );
}
