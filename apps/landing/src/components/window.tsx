import type { ReactNode } from "react";

/** A window with a dithered title bar, outlined and shadowed like the editor's own panels. */
export function Window({
  title,
  children,
  className = "",
}: {
  title: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`flex flex-col border border-line bg-surface shadow-hard ${className}`}
    >
      <div className="relative flex h-8 shrink-0 items-center justify-center border-b border-line">
        <span aria-hidden className="dither absolute inset-1 opacity-40" />
        <span className="label relative bg-surface px-3">{title}</span>
      </div>
      {children}
    </div>
  );
}
