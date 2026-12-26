import { siApple } from "simple-icons";
import { DOWNLOAD_URL } from "../site";
import { BrandIcon } from "./brand-icon";

export function DownloadButton({ className = "" }: { className?: string }) {
  return (
    <a
      href={DOWNLOAD_URL}
      className={`inline-flex h-12 items-center gap-2.5 border border-line bg-solid px-5 font-pixel text-[18px] text-on-solid transition-transform hover:-translate-y-0.5 active:translate-y-px ${className}`}
    >
      <BrandIcon icon={siApple} size={16} />
      Download for macOS
    </a>
  );
}
