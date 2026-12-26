import type { ReactNode } from "react";

/** The page's drafting lines: cells share thin rules, with a handle where they cross. */
export function FeatureGrid({ children }: { children: ReactNode }) {
  return (
    <div className="mx-auto max-w-[1240px] px-5 sm:px-8">
      <div className="grid grid-cols-1 border-l border-rule md:grid-cols-2 lg:grid-cols-3">
        {children}
      </div>
    </div>
  );
}

const handle = "absolute z-[1] size-[9px] border border-faint bg-bg";

export function Feature({
  title,
  text,
  children,
  wide = false,
}: {
  title: string;
  text: ReactNode;
  children: ReactNode;
  wide?: boolean;
}) {
  return (
    <div
      className={`relative flex flex-col border-b border-r border-rule p-5 sm:p-7 ${wide ? "md:col-span-2" : ""}`}
    >
      <span aria-hidden className={`${handle} -bottom-[5px] -right-[5px]`} />
      <span aria-hidden className={`${handle} -bottom-[5px] -left-[5px]`} />
      <div className="relative flex h-[230px] items-center justify-center overflow-hidden border border-line bg-canvas">
        {children}
      </div>
      <h3 className="mt-6 font-pixel text-[22px] leading-tight">{title}</h3>
      <p className="mt-2 max-w-[56ch] text-[15px] leading-relaxed text-muted">
        {text}
      </p>
    </div>
  );
}

/** A small caption inside a demo, such as the mode it is showing. */
export function DemoTag({ children }: { children: ReactNode }) {
  return (
    <span className="absolute bottom-2 left-2 border border-line bg-surface px-2 py-0.5 font-pixel text-[13px]">
      {children}
    </span>
  );
}
