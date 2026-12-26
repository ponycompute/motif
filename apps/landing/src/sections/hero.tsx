import { useEffect, useRef, useState } from "react";
import { DownloadButton } from "../components/download-button";
import { Scene } from "../components/scene";
import { useDemo } from "../components/use-demo";
import { REPOSITORY_URL } from "../site";
import { AgentTerminal } from "./agent-terminal";
import { SmallDemo } from "./small-demo";

/** The editor needs this much room; narrower screens get the small demo, and load no editor. */
const WIDE = "(min-width: 1180px)";

const useWide = (): boolean => {
  const [wide, setWide] = useState(() => window.matchMedia(WIDE).matches);
  useEffect(() => {
    const query = window.matchMedia(WIDE);
    const update = () => setWide(query.matches);
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  return wide;
};

function Pitch() {
  return (
    <div>
      <h1 className="font-pixel text-[42px] leading-[1.02] tracking-[-0.01em] sm:text-[58px] xl:text-[66px]">
        Pixel art for your game,{" "}
        <span className="text-faint">drawn with your agent.</span>
      </h1>
      <p className="mt-6 max-w-[50ch] text-[17px] leading-relaxed text-muted">
        Motif is a full sprite editor that Claude Code, Codex, Cursor and Gemini
        can use too. You share one canvas: watch them draw, paint over it, undo
        any step.
      </p>
      <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-4">
        <DownloadButton />
        <a
          href={REPOSITORY_URL}
          className="font-pixel text-[18px] underline decoration-1 underline-offset-4 hover:decoration-2"
        >
          Source on GitHub
        </a>
      </div>
      <p className="mt-4 text-[13.5px] text-faint">
        Free and open source. For Macs with Apple silicon.
      </p>
    </div>
  );
}

/**
 * The real editor in an iframe, running on an in-page session, with a scripted stand-in
 * for the agent beside the headline. The iframe keeps the editor's own styles and
 * shortcuts to itself.
 */
function WideHero() {
  const frameRef = useRef<HTMLIFrameElement>(null);
  const demo = useDemo(frameRef);
  return (
    <>
      <div className="mx-auto grid max-w-[1240px] grid-cols-[minmax(0,1fr)_minmax(0,440px)] items-center gap-14 px-8 pb-10 pt-12">
        <Pitch />
        <AgentTerminal
          lines={demo.lines}
          disabled={!demo.ready || demo.busy}
          onAsk={demo.ask}
        />
      </div>
      <div className="relative">
        <div className="absolute inset-x-0 -top-24 bottom-0 -z-10">
          <Scene />
        </div>
        <div className="mx-auto max-w-[1240px] px-8 pb-[232px]">
          <iframe
            ref={frameRef}
            src="/try/"
            title="The Motif editor, running in your browser"
            className="h-[720px] w-full border border-line bg-surface shadow-hard"
          />
          <p className="mt-4 w-fit border border-line bg-surface px-3 py-1.5 text-[13.5px] text-muted">
            This is the real editor, running in your browser. Draw on it. The
            agent here follows a script; yours will not.
          </p>
        </div>
      </div>
    </>
  );
}

function NarrowHero() {
  return (
    <>
      <div className="px-5 pb-10 pt-10 sm:px-8">
        <Pitch />
      </div>
      <div className="relative">
        <div className="absolute inset-x-0 -top-16 bottom-0 -z-10">
          <Scene />
        </div>
        <div className="mx-auto max-w-[560px] px-5 pb-[208px]">
          <SmallDemo />
        </div>
      </div>
    </>
  );
}

export function Hero() {
  const wide = useWide();
  return (
    <section
      id="top"
      className="relative isolate overflow-hidden border-b border-line"
    >
      {wide ? <WideHero /> : <NarrowHero />}
    </section>
  );
}
