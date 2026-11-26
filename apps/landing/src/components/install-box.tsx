import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { AGENTS, type AgentId, installCommand } from "../site";

/** The one command that connects an agent, with a tab per agent and a copy button. */
export function InstallBox({ className = "" }: { className?: string }) {
  const [agent, setAgent] = useState<AgentId>("claude");
  const [copied, setCopied] = useState(false);
  const command = installCommand(agent);
  return (
    <div
      className={`w-full max-w-[520px] overflow-hidden rounded-[10px] border border-line bg-surface shadow-soft ${className}`}
    >
      <div
        role="tablist"
        aria-label="Coding agent"
        className="flex gap-1 border-b border-line px-2 pt-2"
      >
        {AGENTS.map((each) => (
          <button
            key={each.id}
            type="button"
            role="tab"
            aria-selected={agent === each.id}
            onClick={() => {
              setAgent(each.id);
              setCopied(false);
            }}
            className="relative rounded-t-md px-3 pb-2.5 pt-1.5 text-[13px] text-muted transition-colors hover:text-ink aria-selected:text-ink"
          >
            {each.label}
            {agent === each.id && (
              <span className="absolute inset-x-2 -bottom-px h-[2px] rounded-full bg-accent" />
            )}
          </button>
        ))}
      </div>
      <div className="flex items-center gap-3 py-3 pl-4 pr-2">
        <code className="flex-1 overflow-x-auto whitespace-nowrap font-mono text-[14px] text-ink">
          <span className="select-none text-faint">$ </span>
          {command}
        </code>
        <button
          type="button"
          onClick={() => {
            void navigator.clipboard.writeText(command).then(() => {
              setCopied(true);
              setTimeout(() => setCopied(false), 1600);
            });
          }}
          className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg px-3 text-[13px] font-medium text-muted transition hover:bg-raised hover:text-ink active:scale-[0.97]"
          aria-label={copied ? "Copied" : `Copy ${command}`}
        >
          {copied ? (
            <Check size={15} strokeWidth={2} className="text-human" />
          ) : (
            <Copy size={15} strokeWidth={1.75} />
          )}
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
    </div>
  );
}
