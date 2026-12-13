import { diffFrames } from "@motif/core";
import { RotateCcw, User } from "lucide-react";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import {
  siAseprite,
  siBevy,
  siGamemaker,
  siGodotengine,
  siUnity,
} from "simple-icons";
import { IDLE_FRAME_MS } from "../art/slime";
import { changedFromPrevious, idleSlime } from "../art/sprite";
import { AgentIcon, type AgentLogo } from "../components/agent-icon";
import { BrandIcon } from "../components/brand-icon";
import { ChangeOutline } from "../components/change-outline";
import { PixelCanvas } from "../components/pixel-canvas";
import { Reveal } from "../components/reveal";

function Cell({
  title,
  text,
  children,
  className = "",
}: {
  title: string;
  text: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`flex flex-col overflow-hidden rounded-[14px] border border-line bg-surface ${className}`}
    >
      <div className="relative flex min-h-[200px] flex-1 items-center justify-center p-6">
        {children}
      </div>
      <div className="border-t border-line p-6">
        <h3 className="text-[17px] font-semibold tracking-[-0.01em]">
          {title}
        </h3>
        <p className="mt-1.5 max-w-[46ch] text-[14.5px] leading-relaxed text-muted">
          {text}
        </p>
      </div>
    </div>
  );
}

/** Four idle frames with what changed since the previous one outlined, as contact_sheet shows the agent. */
function ContactSheet() {
  const sprite = useMemo(idleSlime, []);
  const outlines = useMemo(
    () => sprite.frames.map((_, index) => changedFromPrevious(sprite, index)),
    [sprite],
  );
  const repeated =
    diffFrames(sprite, sprite.frames[1].id, sprite.frames[3].id)
      .changedPixels === 0;
  const [playing, setPlaying] = useState(0);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      return;
    }
    const timer = setInterval(
      () => setPlaying((value) => (value + 1) % sprite.frames.length),
      IDLE_FRAME_MS * 2,
    );
    return () => clearInterval(timer);
  }, [sprite]);
  return (
    <div className="flex w-full flex-col items-center gap-5">
      <div className="grid w-full max-w-[520px] grid-cols-4 gap-3">
        {sprite.frames.map((frame, index) => (
          <figure key={frame.id} className="flex flex-col items-center gap-2">
            <div
              className={`checker relative aspect-square w-full rounded-[6px] ring-1 transition ${
                index === playing ? "ring-accent" : "ring-line"
              }`}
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
            <figcaption className="font-mono text-[11px] text-faint">
              F{index + 1}
            </figcaption>
          </figure>
        ))}
      </div>
      <p className="font-mono text-[12px] text-muted">
        analyze:{" "}
        {repeated
          ? "F2 and F4 are identical, as a bob should be"
          : "no repeated frames"}
      </p>
    </div>
  );
}

function History() {
  const rows: {
    actor: string;
    logo: AgentLogo | null;
    label: string;
    detail: string;
    reverted: boolean;
  }[] = [
    {
      actor: "Claude Code",
      logo: "claude",
      label: "Ground shadow",
      detail: "T5 · 18 px",
      reverted: false,
    },
    {
      actor: "You",
      logo: null,
      label: "Pencil",
      detail: "T4 · 6 px",
      reverted: false,
    },
    {
      actor: "Cursor",
      logo: "cursor",
      label: "Spiky crown",
      detail: "T3 · 41 px",
      reverted: true,
    },
  ];
  return (
    <ol className="product-dark w-full max-w-[300px] rounded-[10px] border border-line bg-surface p-1.5 text-ink">
      {rows.map((row) => (
        <li
          key={row.detail}
          className="flex items-center gap-2 rounded-md px-2 py-2"
        >
          <span
            className={`grid size-5 shrink-0 place-items-center rounded-full ${
              row.logo ? "bg-raised text-ink" : "bg-human/15 text-human"
            }`}
          >
            {row.logo ? (
              <AgentIcon logo={row.logo} size={12} />
            ) : (
              <User size={12} />
            )}
          </span>
          <span className="min-w-0 flex-1">
            <span
              className={`block truncate text-[12.5px] ${row.reverted ? "text-faint line-through" : ""}`}
            >
              <span
                className={`font-semibold ${row.logo ? "text-agent" : "text-human"}`}
              >
                {row.actor}
              </span>{" "}
              {row.label}
            </span>
            <span className="block text-[11px] text-faint">{row.detail}</span>
          </span>
          {row.reverted ? (
            <span className="text-[11px] text-faint">Reverted</span>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-[5px] bg-raised px-1.5 py-0.5 text-[11px] text-muted">
              <RotateCcw size={11} /> Revert
            </span>
          )}
        </li>
      ))}
    </ol>
  );
}

function PointAndAsk() {
  const sprite = useMemo(idleSlime, []);
  return (
    <div className="relative w-[180px]">
      <div className="checker relative aspect-square w-full rounded-[6px]">
        <PixelCanvas
          sprite={sprite}
          frameId="F1"
          label="The finished slime"
          className="size-full"
        />
        <span
          className="absolute outline-1 outline-dashed outline-white shadow-[0_0_0_1px_#000]"
          style={{
            left: "31.25%",
            top: "40.6%",
            width: "37.5%",
            height: "18.75%",
          }}
        />
      </div>
      <span className="product-dark absolute -right-6 bottom-2 inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-line bg-raised px-2 py-1 text-[12px] text-ink shadow-soft">
        <User size={12} className="text-human" />
        Make the eyes bigger
      </span>
    </div>
  );
}

const ENGINES = [siGodotengine, siUnity, siGamemaker, siBevy];

export function Features() {
  return (
    <section
      id="features"
      className="mx-auto max-w-[1200px] scroll-mt-20 px-5 pb-24 md:px-8 md:pb-32"
    >
      <Reveal>
        <h2 className="max-w-[20ch] text-[34px] font-semibold leading-[1.08] tracking-[-0.03em] md:text-[44px]">
          Built so the agent can check itself, and you can overrule it.
        </h2>
      </Reveal>
      <div className="mt-14 grid gap-4 md:grid-cols-6">
        <Reveal className="md:col-span-4">
          <Cell
            className="h-full"
            title="It sees its own work"
            text="Contact sheets outline what changed between frames, and analyze catches stray pixels, repeated frames and characters that slide."
          >
            <div className="dots absolute inset-0" />
            <ContactSheet />
          </Cell>
        </Reveal>
        <Reveal className="md:col-span-2" delay={0.05}>
          <Cell
            className="h-full"
            title="Undo any one step"
            text="Every edit is named and attributed, whichever agent made it. Revert the crown and keep everything drawn after it."
          >
            <History />
          </Cell>
        </Reveal>
        <Reveal className="md:col-span-2" delay={0.05}>
          <Cell
            title="Point, then ask"
            text="Select a region and your agent knows exactly which pixels you mean."
          >
            <PointAndAsk />
          </Cell>
        </Reveal>
        <Reveal className="md:col-span-2" delay={0.1}>
          <Cell
            className="tint"
            title="Exports your engine reads"
            text="Sprite sheets come with frame data in the layout Aseprite exports, which most engines import."
          >
            <div className="flex items-center gap-7 text-ink/80">
              {ENGINES.map((icon) => (
                <BrandIcon key={icon.slug} icon={icon} size={34} />
              ))}
            </div>
          </Cell>
        </Reveal>
        <Reveal className="md:col-span-2" delay={0.15}>
          <Cell
            title="Opens what you have"
            text="Aseprite and Pixelorama files open with their layers, frames and tags. PNGs and sprite sheets open too."
          >
            <div className="flex flex-col items-center gap-4">
              <span className="text-ink/80">
                <BrandIcon icon={siAseprite} size={40} />
              </span>
              <div className="flex gap-2 font-mono text-[12px]">
                {[".aseprite", ".ase", ".pxo", ".png"].map((extension) => (
                  <span
                    key={extension}
                    className="rounded-[6px] border border-line bg-raised px-2 py-1 text-muted"
                  >
                    {extension}
                  </span>
                ))}
              </div>
            </div>
          </Cell>
        </Reveal>
      </div>
    </section>
  );
}
