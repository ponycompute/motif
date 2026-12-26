import { diffFrames } from "@motif/core";
import { Send, Undo2 } from "@motif/editor/pixel-icons";
import { useMemo, useRef } from "react";
import { changedFromPrevious, idleSlime } from "../art/sprite";
import { AgentCursor } from "../components/agent-cursor";
import { AgentIcon, type AgentLogo } from "../components/agent-icon";
import { ChangeOutline } from "../components/change-outline";
import { Feature, FeatureGrid } from "../components/feature";
import { PixelCanvas } from "../components/pixel-canvas";
import { TimelineBand } from "../components/timeline-band";
import { useTicks } from "../components/use-ticks";

/** Four idle frames with what changed since the previous one outlined, as contact_sheet shows the agent. */
function ContactSheet() {
  const ref = useRef<HTMLDivElement>(null);
  const sprite = useMemo(idleSlime, []);
  const outlines = useMemo(
    () => sprite.frames.map((_, index) => changedFromPrevious(sprite, index)),
    [sprite],
  );
  const repeated =
    diffFrames(sprite, sprite.frames[1].id, sprite.frames[3].id)
      .changedPixels === 0;
  const playing = useTicks(ref, 320) % sprite.frames.length;
  return (
    <div ref={ref} className="w-full max-w-[600px] px-4">
      <div className="grid grid-cols-4 gap-2 sm:gap-3">
        {sprite.frames.map((frame, index) => (
          <figure key={frame.id} className="text-center">
            <div
              className={`checker relative aspect-square border ${index === playing ? "border-line shadow-[2px_2px_0_var(--line)]" : "border-faint"}`}
            >
              <PixelCanvas
                sprite={sprite}
                frameId={frame.id}
                label={`Frame ${index + 1}, with the pixels that changed outlined`}
                className="size-full"
              />
              <ChangeOutline
                mask={outlines[index]}
                width={sprite.width}
                height={sprite.height}
              />
            </div>
            <figcaption className="label mt-2 text-faint">
              F{index + 1}
            </figcaption>
          </figure>
        ))}
      </div>
      <p className="mt-3 text-center font-mono text-[12px] text-muted">
        analyze: {repeated ? "F2 and F4 are identical" : "no repeated frames"}
      </p>
    </div>
  );
}

function PointAndAsk() {
  const sprite = useMemo(idleSlime, []);
  return (
    <div className="checker relative size-[190px] border border-line">
      <PixelCanvas
        sprite={sprite}
        frameId="F1"
        label="The slime, with its eyes selected"
        className="size-full"
      />
      <span className="absolute left-[31.25%] top-[40.6%] h-[18.75%] w-[37.5%] outline-1 outline-dashed outline-white shadow-[0_0_0_1px_#000]" />
      <span className="absolute -right-8 bottom-3 border border-line bg-surface px-2.5 py-1 font-pixel text-[14px] shadow-[2px_2px_0_var(--line)]">
        make these bigger
      </span>
    </div>
  );
}

const ROWS: {
  actor: string;
  logo: AgentLogo | null;
  label: string;
  reverted: boolean;
}[] = [
  { actor: "Claude Code", logo: "claude", label: "Shadow", reverted: false },
  { actor: "You", logo: null, label: "Pencil", reverted: false },
  { actor: "Codex", logo: "openai", label: "Spiky crown", reverted: true },
  { actor: "Claude Code", logo: "claude", label: "Shading", reverted: false },
];

function History() {
  return (
    <ol className="w-full max-w-[290px] border border-line bg-surface font-pixel text-[15px] shadow-[3px_3px_0_var(--line)]">
      {ROWS.map((row) => (
        <li
          key={row.label}
          className="flex h-10 items-center gap-2 border-b border-rule px-3 last:border-b-0"
        >
          <span
            className={`min-w-0 flex-1 truncate ${row.reverted ? "text-faint line-through" : ""}`}
          >
            <span className={row.logo ? "text-agent" : "text-human"}>
              {row.actor}
            </span>{" "}
            {row.label}
          </span>
          {row.reverted ? (
            <span className="text-[13px] text-faint">reverted</span>
          ) : (
            <Undo2 size={12} className="shrink-0" />
          )}
        </li>
      ))}
    </ol>
  );
}

function Chat() {
  return (
    <div className="flex w-full max-w-[290px] flex-col border border-line bg-surface text-[13.5px] shadow-[3px_3px_0_var(--line)]">
      <div className="flex border-b border-line font-pixel text-[14px]">
        <span className="px-3 py-1.5 text-faint">Activity</span>
        <span className="bg-solid px-3 py-1.5 text-on-solid">Agent</span>
      </div>
      <p className="ml-10 mr-3 mt-3 border border-rule bg-raised px-2.5 py-1.5">
        Make him blink
      </p>
      <p className="flex gap-2 px-3 py-3 leading-snug">
        <AgentIcon logo="claude" size={14} />
        Added F5 with the eyes shut, for 80 ms.
      </p>
      <div className="flex items-center border-t border-line px-3 py-2 text-faint">
        Ask for a change… <Send size={12} className="ml-auto" />
      </div>
    </div>
  );
}

const SPOTS = [
  [0.3, 0.32],
  [0.62, 0.5],
  [0.42, 0.68],
  [0.24, 0.52],
];

function Cursors() {
  const ref = useRef<HTMLDivElement>(null);
  const sprite = useMemo(idleSlime, []);
  const tick = useTicks(ref, 1100);
  const claude = SPOTS[tick % SPOTS.length];
  const codex = SPOTS[(Math.floor(tick / 2) + 2) % SPOTS.length];
  return (
    <div ref={ref} className="checker relative size-[190px] border border-line">
      <PixelCanvas
        sprite={sprite}
        frameId="F1"
        label="A slime two agents are drawing on"
        className="size-full"
      />
      <AgentCursor name="Claude Code" x={claude[0]} y={claude[1] - 0.12} />
      <AgentCursor
        name="Codex"
        x={codex[0] + 0.16}
        y={codex[1] + 0.12}
        color="#ff9f43"
      />
    </div>
  );
}

export function WithAgent() {
  return (
    <section>
      <TimelineBand
        id="agent"
        tag="With an agent"
        title="Your agent sees what it draws,"
        aside="and you have the last word."
        color="var(--mark-purple)"
      />
      <FeatureGrid>
        <Feature
          wide
          title="It checks its own frames"
          text="Agents get contact sheets with every change outlined, and an analysis that catches stray pixels, repeated frames and feet that slide."
        >
          <ContactSheet />
        </Feature>
        <Feature
          title="Point, then ask"
          text="Select a region and say what to change. The agent only touches the pixels inside it."
        >
          <PointAndAsk />
        </Feature>
        <Feature
          title="Take back any one step"
          text="Every edit has a name and an author. Revert the crown and keep everything drawn after it."
        >
          <History />
        </Feature>
        <Feature
          title="Ask from the editor"
          text="Talk to Claude, Codex or Antigravity in the side panel, without going back to the terminal."
        >
          <Chat />
        </Feature>
        <Feature
          title="More than one at a time"
          text="Each agent has its own named cursor, so you can tell who is drawing what while they work."
        >
          <Cursors />
        </Feature>
      </FeatureGrid>
    </section>
  );
}
