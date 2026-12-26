import { Check, Copy } from "@motif/editor/pixel-icons";
import { type ReactNode, useState } from "react";
import { DownloadButton } from "../components/download-button";
import { TimelineBand } from "../components/timeline-band";
import { AGENTS, type AgentId, COMMAND_SETUP, connectCommand } from "../site";

function Commands({ lines }: { lines: string[] }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex items-start border border-line bg-surface">
      <pre className="min-w-0 flex-1 overflow-x-auto px-4 py-3 font-mono text-[13px] leading-[1.8]">
        {lines.map((line) => (
          <span key={line} className="block">
            <span className="select-none text-human">$ </span>
            {line}
          </span>
        ))}
      </pre>
      <button
        type="button"
        onClick={() => {
          void navigator.clipboard.writeText(lines.join("\n")).then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 1600);
          });
        }}
        aria-label={copied ? "Copied" : "Copy the commands"}
        className="grid size-11 shrink-0 place-items-center border-b border-l border-line hover:bg-raised"
      >
        {copied ? <Check size={24} /> : <Copy size={24} />}
      </button>
    </div>
  );
}

function Step({
  number,
  title,
  text,
  children,
}: {
  number: number;
  title: string;
  text: string;
  children: ReactNode;
}) {
  return (
    <li className="grid gap-6 border-b border-rule py-10 md:grid-cols-[72px_minmax(0,4fr)_minmax(0,6fr)] md:gap-10">
      <span className="grid size-14 place-items-center border border-line font-pixel text-[28px] shadow-[3px_3px_0_var(--line)]">
        {number}
      </span>
      <div>
        <h3 className="font-pixel text-[26px] leading-tight">{title}</h3>
        <p className="mt-2 max-w-[42ch] text-[15.5px] leading-relaxed text-muted">
          {text}
        </p>
      </div>
      <div className="min-w-0 self-center">{children}</div>
    </li>
  );
}

function ConnectAgent() {
  const [agent, setAgent] = useState<AgentId>("claude");
  return (
    <div>
      <div className="flex flex-wrap">
        {AGENTS.map((each) => (
          <button
            key={each.id}
            type="button"
            aria-pressed={agent === each.id}
            onClick={() => setAgent(each.id)}
            className="-mr-px border border-b-0 border-line px-3.5 py-1.5 font-pixel text-[15px] hover:bg-raised aria-pressed:bg-solid aria-pressed:text-on-solid"
          >
            {each.label}
          </button>
        ))}
      </div>
      <Commands key={agent} lines={[connectCommand(agent)]} />
    </div>
  );
}

const FACTS = [
  {
    title: "Runs on your machine",
    text: "The editor and your agent talk over 127.0.0.1. Motif uploads nothing.",
  },
  {
    title: "Lives in your repo",
    text: "Documents are plain JSON in .motif/, next to the game, so git keeps them.",
  },
  {
    title: "No account",
    text: "Open it and draw. The code is on GitHub under the MIT licence.",
  },
];

export function GetStarted() {
  return (
    <section>
      <TimelineBand
        id="start"
        tag="Get started"
        title="Three steps,"
        aside="and no account."
        color="#ffffff"
      />
      <div className="mx-auto max-w-[1240px] px-5 sm:px-8">
        <ol>
          <Step
            number={1}
            title="Get the editor"
            text="Open your game's folder in Motif and start drawing. It updates itself."
          >
            <DownloadButton />
          </Step>
          <Step
            number={2}
            title="Add the motif command"
            text="Agents start Motif with it. Until it is on npm, build it from the source with Bun and Node.js 20 or newer. The command and the browser editor also run without the Mac app."
          >
            <Commands lines={COMMAND_SETUP} />
          </Step>
          <Step
            number={3}
            title="Connect your agent"
            text="Run this in your game's folder, start the agent there, and ask it for a sprite."
          >
            <ConnectAgent />
          </Step>
        </ol>
        <div className="grid gap-8 py-14 md:grid-cols-3">
          {FACTS.map(({ title, text }) => (
            <div key={title}>
              <h3 className="font-pixel text-[20px]">{title}</h3>
              <p className="mt-1.5 max-w-[38ch] text-[15px] leading-relaxed text-muted">
                {text}
              </p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
