import type { InstallStep } from "@motif/session";
import { useEffect, useRef, useState } from "react";
import { shortPath } from "./paths";

/** Writing the files takes a few milliseconds, so lines are let out at a pace one can follow. */
const LINE_MS = 110;

const MARK: Record<InstallStep["kind"], string> = {
  note: "›",
  done: "✓",
  kept: "=",
  error: "✗",
};

/** How many of the steps to show: one more every LINE_MS until it catches up. */
function useRevealed(count: number): number {
  const [shown, setShown] = useState(() =>
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
      ? Number.POSITIVE_INFINITY
      : 0,
  );
  useEffect(() => {
    if (shown >= count) {
      return;
    }
    const timer = setTimeout(() => setShown(shown + 1), LINE_MS);
    return () => clearTimeout(timer);
  }, [shown, count]);
  return Math.min(shown, count);
}

/** What a setup is doing, line by line as in a terminal. */
export function InstallLog({
  title,
  steps,
  running,
  project,
}: {
  title: string;
  steps: InstallStep[];
  running: boolean;
  project: string | undefined;
}) {
  const shown = useRevealed(steps.length);
  const busy = running || shown < steps.length;
  const end = useRef<HTMLDivElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: scrolls as each line appears.
  useEffect(() => {
    end.current?.scrollIntoView({ block: "nearest" });
  }, [shown, busy]);
  return (
    <div className="install-log" role="log" aria-label={`Setting up ${title}`}>
      <div className="log-line prompt">$ Setting up {title}</div>
      {steps.slice(0, shown).map((step, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: lines are only ever added at the end.
        <div key={index} className={`log-line ${step.kind}`}>
          <span aria-hidden>{MARK[step.kind]}</span>
          <span>
            {step.text}
            {step.file && (
              <>
                {" "}
                <span className="log-file">
                  {shortPath(step.file, project)}
                </span>
              </>
            )}
          </span>
        </div>
      ))}
      {busy && <div className="log-cursor" aria-hidden />}
      <div ref={end} />
    </div>
  );
}
