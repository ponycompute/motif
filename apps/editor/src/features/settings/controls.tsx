import { type ReactNode, useState } from "react";

/** One setting: what it is and what it does on the left, the control on the right. */
export function SettingRow({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="setting-row">
      <div className="setting-text">
        <span className="setting-label">{label}</span>
        {hint && <span className="setting-hint">{hint}</span>}
      </div>
      <div className="setting-control">{children}</div>
    </div>
  );
}

export function Toggle({
  checked,
  label,
  onChange,
}: {
  checked: boolean;
  label: string;
  onChange(checked: boolean): void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      className="switch"
      onClick={() => onChange(!checked)}
    >
      <span className="switch-thumb" />
    </button>
  );
}

export function Segmented<Value extends string>({
  value,
  options,
  label,
  onChange,
}: {
  value: Value;
  options: { value: Value; label: string }[];
  label: string;
  onChange(value: Value): void;
}) {
  return (
    <fieldset className="segmented" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          className="segment"
          aria-pressed={value === option.value}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </fieldset>
  );
}

export function ColorField({
  value,
  label,
  onChange,
}: {
  /** "#rrggbb" */
  value: string;
  label: string;
  onChange(value: string): void;
}) {
  return (
    <input
      type="color"
      className="color-picker"
      aria-label={label}
      title={label}
      value={value}
      onChange={(event) => onChange(event.target.value)}
    />
  );
}

const toHexByte = (value: number): string =>
  Math.round(value).toString(16).padStart(2, "0");

/** A colour with transparency: the picker for the colour, a slider for how see-through it is. */
export function AlphaColorField({
  value,
  label,
  onChange,
}: {
  /** "#rrggbb" or "#rrggbbaa" */
  value: string;
  label: string;
  onChange(value: string): void;
}) {
  const rgb = value.slice(0, 7);
  const alpha = value.length === 9 ? Number.parseInt(value.slice(7), 16) : 255;
  return (
    <div className="alpha-color">
      <ColorField
        value={rgb}
        label={label}
        onChange={(next) => onChange(`${next}${toHexByte(alpha)}`)}
      />
      <input
        type="range"
        min={0}
        max={100}
        value={Math.round((alpha / 255) * 100)}
        aria-label={`${label} opacity`}
        onChange={(event) =>
          onChange(
            `${rgb}${toHexByte((Number(event.target.value) / 100) * 255)}`,
          )
        }
      />
      <span className="value">{Math.round((alpha / 255) * 100)}%</span>
    </div>
  );
}

export function PercentSlider({
  value,
  min,
  max,
  label,
  onChange,
}: {
  /** 0 to 1 */
  value: number;
  min: number;
  max: number;
  label: string;
  onChange(value: number): void;
}) {
  return (
    <div className="slider">
      <input
        type="range"
        min={Math.round(min * 100)}
        max={Math.round(max * 100)}
        value={Math.round(value * 100)}
        aria-label={label}
        onChange={(event) => onChange(Number(event.target.value) / 100)}
      />
      <span className="value">{Math.round(value * 100)}%</span>
    </div>
  );
}

/**
 * A number that is committed on Enter or when the field loses focus, kept within range, so
 * typing "128" does not pass through 1 and 12 on the way.
 */
export function NumberField({
  value,
  min,
  max,
  label,
  unit,
  onCommit,
}: {
  value: number;
  min: number;
  max: number;
  label: string;
  unit?: string;
  onCommit(value: number): void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = (): void => {
    if (draft === null) {
      return;
    }
    const parsed = Math.round(Number(draft));
    setDraft(null);
    if (Number.isFinite(parsed) && draft.trim() !== "") {
      const clamped = Math.max(min, Math.min(max, parsed));
      if (clamped !== value) {
        onCommit(clamped);
      }
    }
  };
  return (
    <span className="number-field">
      <input
        type="number"
        min={min}
        max={max}
        aria-label={label}
        value={draft ?? value}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            commit();
          } else if (event.key === "Escape") {
            setDraft(null);
          }
        }}
      />
      {unit && <span className="unit">{unit}</span>}
    </span>
  );
}

/** Copies text, and says so for a moment. */
export function CopyButton({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="small-button"
      onClick={() => {
        void navigator.clipboard.writeText(text).then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        });
      }}
    >
      {copied ? "Copied" : label}
    </button>
  );
}
