import { Mark } from "../components/mark";
import { DOWNLOAD_URL } from "../site";

const LINKS = [
  { href: "#agent", label: "With an agent" },
  { href: "#draw", label: "Draw" },
  { href: "#animate", label: "Animate" },
  { href: "#game", label: "Into your game" },
  { href: "#start", label: "Get started" },
];

export function Nav() {
  return (
    <header className="sticky top-0 z-20 border-b border-line bg-surface">
      <nav className="mx-auto flex h-14 max-w-[1240px] items-center gap-8 px-5 font-pixel sm:px-8">
        <a href="#top" className="flex items-center gap-2.5 text-[20px]">
          <Mark size={20} />
          Motif
        </a>
        <div className="hidden items-center gap-6 text-[16px] text-muted lg:flex">
          {LINKS.map((link) => (
            <a
              key={link.href}
              href={link.href}
              className="underline-offset-4 hover:text-ink hover:underline"
            >
              {link.label}
            </a>
          ))}
        </div>
        <a
          href={DOWNLOAD_URL}
          className="ml-auto inline-flex h-9 items-center rounded-[6px] border border-line bg-surface px-4 text-[16px] hover:bg-raised"
        >
          Download
        </a>
      </nav>
    </header>
  );
}
