import { Reveal } from "../components/reveal";

export function ProductShot() {
  return (
    <section className="mx-auto max-w-[1200px] px-5 pb-8 pt-24 md:px-8 md:pt-32">
      <Reveal className="max-w-[640px]">
        <h2 className="text-[34px] font-semibold leading-[1.08] tracking-[-0.03em] md:text-[44px]">
          Every stroke lands where you can see it.
        </h2>
        <p className="mt-5 max-w-[58ch] text-[17px] leading-relaxed text-muted">
          Agent edits appear on your canvas as they happen, outlined and named,
          next to your own. Layers, frames, palette and history are all there to
          work with.
        </p>
      </Reveal>
      <Reveal delay={0.1} className="mt-12">
        <img
          src="/editor.png"
          width={2400}
          height={1500}
          alt="The Motif editor: a slime sprite on the canvas, the tools on the left, the palette and the agent's activity on the right, and the animation timeline below."
          className="w-full rounded-[14px] border border-line shadow-product"
          loading="lazy"
          decoding="async"
        />
      </Reveal>
    </section>
  );
}
