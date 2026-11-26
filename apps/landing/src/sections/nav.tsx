import { Mark } from "../components/mark";
import { DOWNLOAD_URL } from "../site";

const LINKS = [
  { href: "#how", label: "How it works" },
  { href: "#features", label: "Features" },
  { href: "#faq", label: "FAQ" },
];

export function Nav() {
  return (
    <header className="sticky top-0 z-20 border-b border-transparent bg-bg/80 backdrop-blur-md supports-[backdrop-filter]:bg-bg/70">
      <nav className="mx-auto flex h-16 max-w-[1200px] items-center gap-8 px-5 md:px-8">
        <a
          href="#top"
          className="flex items-center gap-2.5 text-[15px] font-semibold tracking-tight"
        >
          <Mark size={18} />
          Motif
        </a>
        <div className="hidden items-center gap-6 text-[14px] text-muted md:flex">
          {LINKS.map((link) => (
            <a
              key={link.href}
              href={link.href}
              className="transition-colors hover:text-ink"
            >
              {link.label}
            </a>
          ))}
        </div>
        <a
          href={DOWNLOAD_URL}
          className="ml-auto inline-flex h-9 items-center rounded-[10px] border border-line bg-surface px-3.5 text-[13.5px] font-medium shadow-soft transition hover:bg-raised active:translate-y-px"
        >
          Download for macOS
        </a>
      </nav>
    </header>
  );
}
