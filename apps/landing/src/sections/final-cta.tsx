import { DownloadButton } from "../components/download-button";
import { Scene } from "../components/scene";

export function FinalCta() {
  return (
    <section className="relative isolate overflow-hidden border-t border-line">
      <div className="absolute inset-0 -z-10">
        <Scene />
      </div>
      <div className="mx-auto flex max-w-[1240px] flex-col items-center px-5 pb-[300px] pt-20 text-center">
        <div className="border border-line bg-surface px-6 py-10 shadow-hard sm:px-14">
          <h2 className="max-w-[18ch] font-pixel text-[36px] leading-[1.05] sm:text-[52px]">
            Your game needs a slime.
          </h2>
          <DownloadButton className="mt-8" />
        </div>
      </div>
    </section>
  );
}
