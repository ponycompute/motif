import type { SimpleIcon } from "simple-icons";

/** A brand's logo from Simple Icons, in the current text colour. */
export function BrandIcon({
  icon,
  size = 22,
}: {
  icon: SimpleIcon;
  size?: number;
}) {
  return (
    <svg
      role="img"
      aria-label={icon.title}
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="currentColor"
    >
      <path d={icon.path} />
    </svg>
  );
}
