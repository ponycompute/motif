import { FolderGit2, Laptop, UserRoundX } from "lucide-react";
import { siApple } from "simple-icons";
import { BrandIcon } from "../components/brand-icon";
import { Reveal } from "../components/reveal";
import { DOWNLOAD_URL } from "../site";

const FACTS = [
  {
    icon: Laptop,
    title: "Runs on your machine",
    text: "Your agent talks to Motif on 127.0.0.1. Motif uploads nothing.",
  },
  {
    icon: FolderGit2,
    title: "Lives in your repo",
    text: "The document is plain JSON in .motif/, next to the game, so git keeps it.",
  },
  {
    icon: UserRoundX,
    title: "No account",
    text: "Install it and start. There is nothing to sign up for.",
  },
];

export function LocalFirst() {
  return (
    <section className="border-y border-line bg-surface">
      <div className="mx-auto grid max-w-[1200px] gap-16 px-5 py-24 md:px-8 md:py-28 lg:grid-cols-[minmax(0,7fr)_minmax(0,4fr)]">
        <Reveal>
          <h2 className="max-w-[22ch] text-[34px] font-semibold leading-[1.1] tracking-[-0.03em] md:text-[44px]">
            Your sprites stay with your game.
          </h2>
          <div className="mt-12 grid gap-8 sm:grid-cols-3">
            {FACTS.map(({ icon: Icon, title, text }) => (
              <div key={title}>
                <Icon size={20} strokeWidth={1.75} className="text-accent" />
                <h3 className="mt-4 text-[15px] font-semibold">{title}</h3>
                <p className="mt-1.5 text-[14px] leading-relaxed text-muted">
                  {text}
                </p>
              </div>
            ))}
          </div>
        </Reveal>
        <Reveal delay={0.1} className="lg:border-l lg:border-line lg:pl-12">
          <img
            src="/app-icon.png"
            width={256}
            height={256}
            alt="The Motif app icon"
            className="size-20 drop-shadow-[0_10px_24px_rgb(20_24_40/0.3)]"
          />
          <h3 className="mt-6 text-[22px] font-semibold tracking-[-0.02em]">
            Motif for Mac
          </h3>
          <p className="mt-2 max-w-[36ch] text-[15px] leading-relaxed text-muted">
            The editor in its own window, one per game project. It stays up
            while your agent is still working, even after you close it.
          </p>
          <a
            href={DOWNLOAD_URL}
            className="mt-7 inline-flex h-11 items-center gap-2 rounded-[10px] bg-ink px-5 text-[14.5px] font-medium text-bg transition hover:opacity-90 active:translate-y-px"
          >
            <BrandIcon icon={siApple} size={15} />
            Download for macOS
          </a>
        </Reveal>
      </div>
    </section>
  );
}
