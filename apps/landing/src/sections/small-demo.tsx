import type { Rect, Sprite } from "@motif/core";
import { useMemo, useRef } from "react";
import { SLIME_SIZE, type SlimeStage } from "../art/slime";
import { blankSlime, idleSlime, paintStage } from "../art/sprite";
import { AgentCursor } from "../components/agent-cursor";
import { AgentIcon } from "../components/agent-icon";
import { PixelCanvas } from "../components/pixel-canvas";
import { useTicks } from "../components/use-ticks";
import { Window } from "../components/window";

interface Step {
  label: string;
  detail: string;
  sprite: Sprite;
  rect: Rect | null;
}

const STAGES: { stage: SlimeStage; label: string }[] = [
  { stage: "outline", label: "Block in the silhouette" },
  { stage: "body", label: "Body and shading" },
  { stage: "details", label: "Eyes and shine" },
  { stage: "eyes", label: "Bigger eyes" },
  { stage: "shadow", label: "Ground shadow" },
];

/** The document after each of the agent's edits, made with Motif's own engine. */
function story(): Step[] {
  const steps = STAGES.map(({ label }, index): Step => {
    const sprite = blankSlime();
    let result = { rect: null as Rect | null, changedPixels: 0 };
    for (const { stage } of STAGES.slice(0, index + 1)) {
      result = paintStage(sprite, stage);
    }
    return {
      label,
      detail: `${result.changedPixels} px`,
      sprite,
      rect: result.rect,
    };
  });
  steps.push({
    label: "Idle, 4 frames",
    detail: "tagged idle",
    sprite: idleSlime(),
    rect: null,
  });
  return steps;
}

const TICKS_PER_STEP = 8;
const IDLE_TICKS = 32;

/** The story of the live demo in miniature, for screens too small for the editor. */
export function SmallDemo() {
  const ref = useRef<HTMLDivElement>(null);
  const steps = useMemo(story, []);
  const drawing = (steps.length - 1) * TICKS_PER_STEP;
  const tick = useTicks(ref, 160, drawing) % (drawing + IDLE_TICKS);
  const index = Math.min(steps.length - 1, Math.floor(tick / TICKS_PER_STEP));
  const step = steps[index];
  const frame = step.sprite.frames[tick % step.sprite.frames.length];
  const done = steps.slice(0, index + 1).reverse();
  return (
    <div ref={ref}>
      <Window title="Slime 32×32">
        <div className="grid place-items-center bg-canvas p-6">
          <div className="checker relative aspect-square w-full max-w-[288px] border border-line shadow-hard">
            <PixelCanvas
              sprite={step.sprite}
              frameId={frame.id}
              label="The slime the agent is drawing"
              className="absolute inset-0 size-full"
            />
            {step.rect && (
              <AgentCursor
                name="Claude Code"
                note={step.label}
                x={(step.rect.x + step.rect.width / 2) / SLIME_SIZE}
                y={(step.rect.y + step.rect.height / 2) / SLIME_SIZE}
              />
            )}
          </div>
        </div>
        <ol className="h-[132px] overflow-hidden border-t border-line px-3 py-2">
          {done.map((entry) => (
            <li
              key={entry.label}
              className="flex h-[29px] items-center gap-2 font-pixel text-[15px]"
            >
              <AgentIcon logo="claude" size={14} />
              <span className="truncate">{entry.label}</span>
              <span className="ml-auto text-[13px] text-faint">
                {entry.detail}
              </span>
            </li>
          ))}
        </ol>
      </Window>
      <p className="mt-4 w-fit border border-line bg-surface px-3 py-1.5 text-[13.5px] text-muted">
        Open this page on a wider screen to try the real editor.
      </p>
    </div>
  );
}
