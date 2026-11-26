import { Mark } from "../components/mark";

export function Footer() {
  return (
    <footer className="border-t border-line">
      <div className="mx-auto flex max-w-[1200px] flex-col gap-6 px-5 py-10 text-[13.5px] text-muted md:flex-row md:items-center md:px-8">
        <span className="flex items-center gap-2.5 font-semibold text-ink">
          <Mark size={16} />
          Motif
        </span>
        <span>
          A pixel-art and sprite-animation editor for you and your coding agent.
        </span>
        <nav className="flex gap-5 md:ml-auto">
          <a href="#how" className="hover:text-ink">
            How it works
          </a>
          <a href="#features" className="hover:text-ink">
            Features
          </a>
          <a href="#faq" className="hover:text-ink">
            FAQ
          </a>
        </nav>
        <span className="text-faint">© 2026 Motif</span>
      </div>
    </footer>
  );
}
