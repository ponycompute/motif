import { motion, useReducedMotion } from "motion/react";
import { siApple } from "simple-icons";
import { BrandIcon } from "../components/brand-icon";
import { InstallBox } from "../components/install-box";
import { PixelField } from "../components/pixel-field";
import { DOWNLOAD_URL } from "../site";
import { AgentDemo } from "./agent-demo";

const rise = (delay: number, reduce: boolean | null) => ({
  initial: reduce ? false : { opacity: 0, y: 16 },
  animate: { opacity: 1, y: 0 },
  transition: { duration: 0.8, delay, ease: [0.16, 1, 0.3, 1] as const },
});

export function Hero() {
  const reduce = useReducedMotion();
  return (
    <section id="top" className="relative">
      <div className="mx-auto grid max-w-[1200px] items-center gap-12 px-5 pb-16 pt-12 md:px-8 md:pt-20 lg:grid-cols-[1fr_minmax(0,560px)] lg:gap-14">
        <div>
          <motion.h1
            {...rise(0, reduce)}
            className="text-[36px] font-semibold leading-[1.04] tracking-[-0.035em] sm:text-[48px] lg:text-[52px] xl:text-[56px]"
          >
            Pixel art your coding agent can draw.
          </motion.h1>
          <motion.p
            {...rise(0.08, reduce)}
            className="mt-6 max-w-[44ch] text-[17px] leading-relaxed text-muted md:text-[18px]"
          >
            A real sprite editor for Claude Code, Codex, Cursor and Gemini.
            Watch every stroke, paint over it, undo any step.
          </motion.p>
          <motion.div
            {...rise(0.16, reduce)}
            className="mt-9 flex flex-col items-start gap-4"
          >
            <InstallBox />
            <a
              href={DOWNLOAD_URL}
              className="inline-flex items-center gap-2 text-[14px] font-medium text-muted transition-colors hover:text-ink"
            >
              <BrandIcon icon={siApple} size={14} />
              Download for macOS
            </a>
          </motion.div>
        </div>
        <motion.div {...rise(0.24, reduce)}>
          <AgentDemo />
        </motion.div>
      </div>
      <PixelField className="h-20 opacity-80" />
    </section>
  );
}
