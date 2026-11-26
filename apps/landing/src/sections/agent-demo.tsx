import type { Rect, Sprite } from "@motif/core";
import { RotateCcw, User } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { IDLE_FRAME_MS, SLIME_SIZE, type SlimeStage } from "../art/slime";
import { blankSlime, idleSlime, paintStage } from "../art/sprite";
import { AgentIcon } from "../components/agent-icon";
import { Mark } from "../components/mark";
import { PixelCanvas } from "../components/pixel-canvas";

interface Entry {
  id: string;
  actor: "agent" | "human";
  label: string;
  detail: string;
}

/** The story the demo plays: an agent draws, you point at the eyes, the agent fixes them. */
type Beat =
  | { kind: "agent"; stage: SlimeStage; label: string; wait: number }
  | { kind: "point"; rect: Rect; note: string; wait: number }
  | { kind: "idle"; wait: number }
  | { kind: "reset"; wait: number };

const EYES: Rect = { x: 10, y: 13, width: 12, height: 6 };

const SCRIPT: Beat[] = [
  {
    kind: "agent",
    stage: "outline",
    label: "Block in the silhouette",
    wait: 1500,
  },
  { kind: "agent", stage: "body", label: "Body and shading", wait: 1500 },
  { kind: "agent", stage: "details", label: "Eyes and shine", wait: 1700 },
  { kind: "point", rect: EYES, note: "Make the eyes bigger", wait: 1900 },
  { kind: "agent", stage: "eyes", label: "Bigger eyes", wait: 1500 },
  { kind: "agent", stage: "shadow", label: "Ground shadow", wait: 1300 },
  { kind: "idle", wait: 4200 },
  { kind: "reset", wait: 700 },
];

const box = (rect: Rect) => ({
  left: `${(rect.x / SLIME_SIZE) * 100}%`,
  top: `${(rect.y / SLIME_SIZE) * 100}%`,
  width: `${(rect.width / SLIME_SIZE) * 100}%`,
  height: `${(rect.height / SLIME_SIZE) * 100}%`,
});

function finishedState(): { sprite: Sprite; entries: Entry[] } {
  const sprite = idleSlime();
  const entries = SCRIPT.flatMap((beat, index): Entry[] =>
    beat.kind === "agent"
      ? [
          {
            id: `T${index + 1}`,
            actor: "agent",
            label: beat.label,
            detail: "paint_grid",
          },
        ]
      : [],
  ).reverse();
  return { sprite, entries };
}

/** A working miniature of Motif's editor, drawn by Motif's own engine as the story plays. */
export function AgentDemo() {
  const reduce = useReducedMotion();
  const spriteRef = useRef<Sprite>(blankSlime());
  const [version, setVersion] = useState(0);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [flash, setFlash] = useState<{ rect: Rect; seq: number } | null>(null);
  const [pointer, setPointer] = useState<{ rect: Rect; note: string } | null>(
    null,
  );
  const [frame, setFrame] = useState("F1");
  const [frames, setFrames] = useState(1);

  useEffect(() => {
    if (reduce) {
      const done = finishedState();
      spriteRef.current = done.sprite;
      setEntries(done.entries);
      setFrames(done.sprite.frames.length);
      setVersion((value) => value + 1);
      return;
    }
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let ticker: ReturnType<typeof setInterval> | undefined;
    let step = 0;
    let transaction = 0;

    const run = (): void => {
      if (cancelled) {
        return;
      }
      const beat = SCRIPT[step % SCRIPT.length];
      step++;
      if (beat.kind === "agent") {
        const { rect, changedPixels } = paintStage(
          spriteRef.current,
          beat.stage,
        );
        transaction++;
        setVersion((value) => value + 1);
        setPointer(null);
        if (rect) {
          setFlash({ rect, seq: transaction });
        }
        setEntries((current) => [
          {
            id: `T${transaction}`,
            actor: "agent",
            label: beat.label,
            detail: `${changedPixels} px`,
          },
          ...current,
        ]);
      } else if (beat.kind === "point") {
        setFlash(null);
        setPointer({ rect: beat.rect, note: beat.note });
      } else if (beat.kind === "idle") {
        spriteRef.current = idleSlime();
        transaction++;
        setFrames(spriteRef.current.frames.length);
        setFlash(null);
        setEntries((current) => [
          {
            id: `T${transaction}`,
            actor: "agent",
            label: "Idle, 4 frames",
            detail: "tagged idle",
          },
          ...current,
        ]);
        let index = 0;
        ticker = setInterval(() => {
          index = (index + 1) % spriteRef.current.frames.length;
          setFrame(spriteRef.current.frames[index].id);
        }, IDLE_FRAME_MS);
      } else {
        clearInterval(ticker);
        spriteRef.current = blankSlime();
        transaction = 0;
        setFrame("F1");
        setFrames(1);
        setEntries([]);
        setFlash(null);
        setVersion((value) => value + 1);
      }
      timer = setTimeout(run, beat.wait);
    };
    timer = setTimeout(run, 600);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      clearInterval(ticker);
    };
  }, [reduce]);

  return (
    <div className="product-dark overflow-hidden rounded-[14px] border border-line bg-surface text-ink shadow-product">
      <div className="flex h-11 items-center gap-3 border-b border-line px-4 text-[13px]">
        <Mark size={14} />
        <span className="font-semibold">Motif</span>
        <span className="mx-auto truncate text-muted">
          game <span className="text-faint">/</span>{" "}
          <span className="font-medium text-ink">Slime</span>{" "}
          <span className="tabular-nums">32×32</span>
        </span>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-line px-2.5 py-0.5 text-[12px] text-muted">
          <span className="size-1.5 rounded-full bg-human" />
          Live
        </span>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-[1fr_224px]">
        <div className="relative grid place-items-center bg-canvas px-6 py-8">
          <div className="checker relative aspect-square w-full max-w-[300px] shadow-[0_0_0_1px_rgb(0_0_0/0.5)]">
            <PixelCanvas
              sprite={spriteRef.current}
              frameId={frame}
              version={version}
              label="The slime the agent is drawing"
              className="absolute inset-0 size-full"
            />
            <AnimatePresence>
              {flash && (
                <motion.div
                  key={flash.seq}
                  className="pointer-events-none absolute outline-2 outline-agent"
                  style={box(flash.rect)}
                  initial={{ opacity: 0 }}
                  animate={{ opacity: [1, 1, 0] }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 1.4, times: [0, 0.6, 1] }}
                >
                  <span className="absolute -top-6 left-[-2px] whitespace-nowrap rounded-[3px] bg-agent px-1.5 py-0.5 text-[11px] font-semibold text-[#1a0f26]">
                    Claude Code
                  </span>
                </motion.div>
              )}
              {pointer && (
                <motion.div
                  key="pointer"
                  className="pointer-events-none absolute outline-1 outline-dashed outline-white shadow-[0_0_0_1px_#000]"
                  style={box(pointer.rect)}
                  initial={{ opacity: 0, scale: 0.96 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0 }}
                >
                  <span className="absolute left-0 top-[calc(100%+8px)] inline-flex items-center gap-1.5 whitespace-nowrap rounded-md bg-raised px-2 py-1 text-[12px] text-ink shadow-soft">
                    <User size={12} className="text-human" />
                    {pointer.note}
                  </span>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
        {/* The canvas sets the height; the list is laid over its column so new entries push
            old ones out of view instead of making the demo taller. */}
        <div className="relative hidden border-l border-line sm:block">
          <div className="px-4 pb-2 pt-3 text-[11px] font-semibold uppercase tracking-[0.06em] text-muted">
            Activity
          </div>
          <ol className="absolute inset-x-0 bottom-0 top-9 flex flex-col gap-0.5 overflow-hidden px-2 pb-3 [mask-image:linear-gradient(to_bottom,black_75%,transparent)]">
            <AnimatePresence initial={false}>
              {entries.slice(0, 6).map((entry) => (
                <motion.li
                  key={entry.id}
                  layout={!reduce}
                  initial={reduce ? false : { opacity: 0, y: -8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
                  className="group flex items-start gap-2 rounded-md px-2 py-1.5"
                >
                  <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-raised text-ink">
                    <AgentIcon logo="claude" size={12} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="line-clamp-2 block text-[12.5px] leading-snug">
                      <span className="font-semibold text-agent">
                        Claude Code
                      </span>{" "}
                      {entry.label}
                    </span>
                    <span className="block text-[11px] text-faint">
                      {entry.id} · {entry.detail}
                    </span>
                  </span>
                  <RotateCcw
                    size={12}
                    className="mt-1 shrink-0 text-faint opacity-0 transition group-hover:opacity-100"
                  />
                </motion.li>
              ))}
            </AnimatePresence>
          </ol>
        </div>
      </div>
      <div className="flex h-12 items-center gap-1.5 border-t border-line px-4">
        {Array.from({ length: 4 }, (_, index) => {
          const exists = index < frames;
          const active = spriteRef.current.frames[index]?.id === frame;
          return (
            <span
              // biome-ignore lint/suspicious/noArrayIndexKey: four fixed frame slots.
              key={index}
              className={`grid h-7 w-8 place-items-center rounded-[5px] text-[11px] tabular-nums transition-colors ${
                active
                  ? "bg-accent/20 text-ink ring-1 ring-accent"
                  : exists
                    ? "bg-raised text-muted"
                    : "border border-dashed border-line text-faint"
              }`}
            >
              {index + 1}
            </span>
          );
        })}
        <span className="ml-auto text-[12px] text-faint">
          {frames > 1 ? "idle · 160 ms" : "1 frame"}
        </span>
      </div>
    </div>
  );
}
