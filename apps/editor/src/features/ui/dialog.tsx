import { type ReactNode, useEffect, useRef } from "react";

interface DialogProps {
  title: string;
  onClose(): void;
  children: ReactNode;
  className?: string;
  /** False when the content shows its own heading. */
  showTitle?: boolean;
}

/** A modal on the browser's own <dialog>, so focus trapping and Esc come for free. */
export function Dialog({
  title,
  onClose,
  children,
  className,
  showTitle = true,
}: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className={className ? `dialog ${className}` : "dialog"}
      aria-label={title}
      onClose={onClose}
      onCancel={onClose}
    >
      {showTitle && <h2>{title}</h2>}
      {children}
    </dialog>
  );
}

/** A whole-number field for a canvas side. */
export function SizeField({
  label,
  value,
  max,
  onChange,
}: {
  label: string;
  value: number;
  max: number;
  onChange(value: number): void;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      <input
        type="number"
        min={1}
        max={max}
        step={1}
        value={Number.isNaN(value) ? "" : value}
        onChange={(event) => onChange(Math.round(event.target.valueAsNumber))}
      />
      <span className="unit">px</span>
    </label>
  );
}

export function isValidSide(value: number, max: number): boolean {
  return Number.isInteger(value) && value >= 1 && value <= max;
}
