import { siApple } from "simple-icons";
import { BrandIcon } from "../components/brand-icon";
import { InstallBox } from "../components/install-box";
import { PixelField } from "../components/pixel-field";
import { Reveal } from "../components/reveal";
import { DOWNLOAD_URL } from "../site";

export function FinalCta() {
  return (
    <section className="relative overflow-hidden">
      <PixelField className="h-16 opacity-70" />
      <div className="mx-auto flex max-w-[1200px] flex-col items-center px-5 py-24 text-center md:px-8 md:py-28">
        <Reveal className="flex flex-col items-center">
          <h2 className="max-w-[16ch] text-[38px] font-semibold leading-[1.05] tracking-[-0.035em] md:text-[56px]">
            Give your agent a sprite editor.
          </h2>
          <InstallBox className="mt-10 text-left" />
          <a
            href={DOWNLOAD_URL}
            className="mt-5 inline-flex items-center gap-2 text-[14px] font-medium text-muted transition-colors hover:text-ink"
          >
            <BrandIcon icon={siApple} size={14} />
            Download for macOS
          </a>
        </Reveal>
      </div>
    </section>
  );
}
