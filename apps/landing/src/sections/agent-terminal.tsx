import { useEffect, useRef } from "react";
import { DEMO_PROMPTS, type TranscriptLine } from "../components/use-demo";
import { Window } from "../components/window";
import type { DemoCommand } from "../try/messages";

/** The agent's side of the live demo: its transcript, and the prompts a visitor can send. */
export function AgentTerminal({
  lines,
  disabled,
  onAsk,
}: {
  lines: TranscriptLine[];
  disabled: boolean;
  onAsk: (command: DemoCommand) => void;
}) {
  const logRef = useRef<HTMLDivElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: follows the transcript as it grows.
  useEffect(() => {
    const log = logRef.current;
    log?.scrollTo({ top: log.scrollHeight });
  }, [lines]);
  return (
    <Window title="claude — your-game" className="h-[372px]">
      <div
        ref={logRef}
        role="log"
        aria-label="What the agent is doing"
        className="min-h-0 flex-1 overflow-y-auto px-4 py-3 font-mono text-[12.5px] leading-[1.65]"
      >
        {lines.length === 0 && (
          <p className="text-faint">Starting the editor…</p>
        )}
        {lines.map((line) =>
          line.kind === "you" ? (
            <p key={line.id} className="mt-2 font-medium first:mt-0">
              <span className="text-human">&gt; </span>
              {line.text}
            </p>
          ) : line.kind === "call" ? (
            <p key={line.id} className="flex gap-2">
              <span className="text-agent">■</span>
              <span>motif {line.tool}</span>
              <span className="min-w-0 truncate text-faint">{line.text}</span>
            </p>
          ) : (
            <p key={line.id} className="text-muted">
              {line.text}
            </p>
          ),
        )}
      </div>
      <div className="border-t border-line p-3">
        <div className="flex flex-wrap gap-1.5">
          {DEMO_PROMPTS.map(({ command, prompt }) => (
            <button
              key={command}
              type="button"
              disabled={disabled}
              onClick={() => onAsk(command)}
              className="h-8 border border-line bg-surface px-2.5 font-pixel text-[14px] transition-colors enabled:hover:bg-solid enabled:hover:text-on-solid disabled:opacity-45"
            >
              {prompt}
            </button>
          ))}
        </div>
      </div>
    </Window>
  );
}
