import { useEffect, useRef, useState } from "react";
import { AgentIcon } from "../components/agent-icon";
import { Reveal } from "../components/reveal";
import {
  type DemoCommand,
  type DemoStatus,
  isFromDemo,
  type ToDemo,
} from "../try/messages";

const COMMANDS: { command: DemoCommand; label: string }[] = [
  { command: "slime", label: "Draw a slime" },
  { command: "eyes", label: "Make the eyes bigger" },
  { command: "idle", label: "Animate an idle" },
  { command: "reset", label: "Start over" },
];

const IDLE_TEXT =
  "Or draw on the canvas yourself: B is the pencil, G fills, \u2318Z undoes.";

/**
 * The real editor in an iframe, running on an in-page session, with a scripted stand-in
 * for the agent. The iframe keeps the editor's own styles and shortcuts to itself.
 */
export function LiveEditor() {
  const frameRef = useRef<HTMLIFrameElement>(null);
  const [ready, setReady] = useState(false);
  const [status, setStatus] = useState<DemoStatus>({ busy: false, text: "" });
  const started = useRef(false);

  const send = (command: DemoCommand): void => {
    const message: ToDemo = {
      source: "motif-landing",
      type: "command",
      command,
    };
    frameRef.current?.contentWindow?.postMessage(
      message,
      window.location.origin,
    );
  };

  useEffect(() => {
    const onMessage = (event: MessageEvent): void => {
      if (event.origin !== window.location.origin || !isFromDemo(event.data)) {
        return;
      }
      if (event.data.type === "ready") {
        setReady(true);
      } else {
        setStatus(event.data.status);
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  // The agent draws once by itself when the editor first comes into view.
  // biome-ignore lint/correctness/useExhaustiveDependencies: send reads the iframe ref.
  useEffect(() => {
    const frame = frameRef.current;
    if (!ready || !frame || started.current) {
      return;
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting && !started.current) {
          started.current = true;
          send("slime");
          observer.disconnect();
        }
      },
      { threshold: 0.5 },
    );
    observer.observe(frame);
    return () => observer.disconnect();
  }, [ready]);

  return (
    <section className="mx-auto max-w-[1200px] px-5 pb-8 pt-24 md:px-8 md:pt-32">
      <Reveal className="max-w-[660px]">
        <h2 className="text-[34px] font-semibold leading-[1.08] tracking-[-0.03em] md:text-[44px]">
          Try the real editor, right here.
        </h2>
        <p className="mt-5 max-w-[58ch] text-[17px] leading-relaxed text-muted">
          Ask the agent for a slime and watch it draw, then paint over it,
          select its eyes, undo any step. It all runs in your browser.
        </p>
      </Reveal>

      <Reveal delay={0.1} className="mt-10 hidden md:block">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <span className="mr-1 inline-flex items-center gap-2 text-[14px] font-medium">
            <AgentIcon logo="claude" size={16} />
            Ask Claude Code
          </span>
          {COMMANDS.map(({ command, label }) => (
            <button
              key={command}
              type="button"
              disabled={!ready || status.busy}
              onClick={() => send(command)}
              className="h-9 rounded-[10px] border border-line bg-surface px-3.5 text-[13.5px] font-medium shadow-soft transition hover:bg-raised active:translate-y-px disabled:cursor-default disabled:opacity-50"
            >
              {label}
            </button>
          ))}
        </div>
        <p
          className="mb-4 flex min-h-6 items-center gap-2 text-[14px] text-muted"
          aria-live="polite"
        >
          {status.busy && (
            <span
              className="size-1.5 animate-pulse rounded-full bg-agent"
              aria-hidden
            />
          )}
          {status.text || IDLE_TEXT}
        </p>
        <iframe
          ref={frameRef}
          src="/try/"
          title="The Motif editor, running in your browser"
          className="h-[680px] w-full rounded-[14px] border border-line bg-[#191a1f] shadow-product"
        />
      </Reveal>

      <Reveal delay={0.1} className="mt-10 md:hidden">
        <img
          src="/editor.png"
          width={2400}
          height={1500}
          alt="The Motif editor: a slime sprite on the canvas, the tools on the left, the palette and the agent's activity on the right, and the animation timeline below."
          className="w-full rounded-[14px] border border-line shadow-product"
          loading="lazy"
          decoding="async"
        />
        <p className="mt-4 text-[14px] text-muted">
          Open this page on a larger screen to try the editor.
        </p>
      </Reveal>
    </section>
  );
}
