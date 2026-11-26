/** Motif's mark: the same four blocks as the editor's top bar and the app icon. */
export function Mark({ size = 20 }: { size?: number }) {
  const unit = size / 16;
  const block = (x: number, y: number, side: number, color: string) => (
    <span
      className="absolute"
      style={{
        left: x * unit,
        top: y * unit,
        width: side * unit,
        height: side * unit,
        background: color,
      }}
    />
  );
  return (
    <span
      aria-hidden
      className="relative inline-block shrink-0"
      style={{ width: size, height: size }}
    >
      {block(0, 0, 8, "var(--mark-purple)")}
      {block(8, 8, 8, "var(--mark-blue)")}
      {block(8, 0, 4, "var(--mark-green)")}
      {block(4, 12, 4, "var(--mark-green)")}
    </span>
  );
}
