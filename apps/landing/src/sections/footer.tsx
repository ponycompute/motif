import { Mark } from "../components/mark";
import { REPOSITORY_URL } from "../site";

export function Footer() {
  return (
    <footer className="border-t border-line bg-surface">
      <div className="mx-auto flex max-w-[1240px] flex-wrap items-center gap-x-8 gap-y-3 px-5 py-6 font-pixel text-[15px] text-muted sm:px-8">
        <span className="flex items-center gap-2.5 text-ink">
          <Mark size={16} />
          Motif
        </span>
        <a href={REPOSITORY_URL} className="hover:text-ink hover:underline">
          GitHub
        </a>
        <a
          href={`${REPOSITORY_URL}/releases`}
          className="hover:text-ink hover:underline"
        >
          Releases
        </a>
        <a href="#faq" className="hover:text-ink hover:underline">
          Questions
        </a>
        <span className="font-sans text-[13px] text-faint sm:ml-auto">
          © 2026 Motif
        </span>
      </div>
    </footer>
  );
}
