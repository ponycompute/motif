import { useMemo } from "react";
import { idleSlime } from "../art/sprite";
import { PixelCanvas } from "../components/pixel-canvas";
import { Reveal } from "../components/reveal";
import { installCommand } from "../site";

function SheetThumbnail() {
  const sprite = useMemo(idleSlime, []);
  return (
    <span className="checker-small flex h-8 overflow-hidden rounded-[4px] border border-line">
      {sprite.frames.map((frame) => (
        <PixelCanvas
          key={frame.id}
          sprite={sprite}
          frameId={frame.id}
          label=""
          className="size-8"
        />
      ))}
    </span>
  );
}

const STEPS = [
  {
    verb: "Install",
    text: "One command writes the MCP config and a skill your agent reads before it draws.",
    visual: (
      <pre className="overflow-x-auto rounded-[10px] border border-line bg-surface p-4 font-mono text-[13px] leading-6 text-muted">
        <span className="text-ink">
          <span className="select-none text-faint">$ </span>
          {installCommand("claude")}
        </span>
        {"\n"}Wrote ~/.claude.json{"\n"}Wrote ~/.claude/skills/motif/SKILL.md
      </pre>
    ),
  },
  {
    verb: "Ask",
    text: "Describe the sprite in plain words. The agent blocks it in, shades it, and checks its own screenshots before it says it is done.",
    visual: (
      <p className="rounded-[10px] rounded-bl-[3px] border border-line bg-surface p-4 text-[15px] leading-relaxed">
        Draw a 32x32 slime with a seven-colour palette, give it a four-frame
        idle, and export a sprite sheet to assets/.
      </p>
    ),
  },
  {
    verb: "Ship",
    text: (
      <>
        Exports land in your project, ready for the engine.{" "}
        <code className="font-mono text-[14px] text-ink">motif export</code>{" "}
        writes them again after every change, in a build script or CI.
      </>
    ),
    visual: (
      <ul className="divide-y divide-line overflow-hidden rounded-[10px] border border-line bg-surface font-mono text-[13px]">
        <li className="flex items-center gap-3 px-4 py-2.5">
          <SheetThumbnail />
          <span>assets/slime.png</span>
          <span className="ml-auto text-faint">128×32</span>
        </li>
        <li className="flex items-center gap-3 px-4 py-2.5">
          <span className="w-32 text-faint">frames, tags</span>
          <span>assets/slime.json</span>
        </li>
        <li className="flex items-center gap-3 px-4 py-2.5">
          <span className="w-32 text-faint">preview</span>
          <span>assets/slime.gif</span>
        </li>
      </ul>
    ),
  },
];

export function HowItWorks() {
  return (
    <section
      id="how"
      className="mx-auto max-w-[1200px] scroll-mt-20 px-5 py-24 md:px-8 md:py-32"
    >
      <Reveal>
        <h2 className="max-w-[18ch] text-[34px] font-semibold leading-[1.08] tracking-[-0.03em] md:text-[44px]">
          From one command to sprites in your repo.
        </h2>
      </Reveal>
      <div className="mt-14 flex flex-col">
        {STEPS.map((step, index) => (
          <Reveal key={step.verb} delay={index * 0.05}>
            <div className="grid gap-6 border-t border-line py-10 md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] md:gap-16">
              <div>
                <h3 className="text-[26px] font-semibold tracking-[-0.02em]">
                  {step.verb}
                </h3>
                <p className="mt-3 max-w-[40ch] text-[16px] leading-relaxed text-muted">
                  {step.text}
                </p>
              </div>
              <div className="self-center">{step.visual}</div>
            </div>
          </Reveal>
        ))}
      </div>
    </section>
  );
}
