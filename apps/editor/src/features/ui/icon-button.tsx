import type { LucideIcon } from "lucide-react";

interface IconButtonProps {
  icon: LucideIcon;
  /** Shown as the tooltip and read by screen readers. */
  label: string;
  shortcut?: string;
  pressed?: boolean;
  disabled?: boolean;
  size?: number;
  className?: string;
  onClick(): void;
}

export function IconButton({
  icon: Icon,
  label,
  shortcut,
  pressed,
  disabled,
  size = 16,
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
      <Icon size={size} strokeWidth={1.75} aria-hidden />
    </button>
  );
}
