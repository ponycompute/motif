import { Plus } from "lucide-react";
import { Reveal } from "../components/reveal";

const QUESTIONS = [
  {
    question: "Which agents work with Motif?",
    answer:
      "Any agent that can use an MCP server. One install command sets up Claude Code, Codex, Cursor or Gemini CLI; for anything else, point it at motif mcp.",
  },
  {
    question: "Does my agent have to be good at art?",
    answer:
      "It helps to describe the style you want. Motif shows the agent enlarged screenshots, contact sheets and an analysis of its frames, so it can see its mistakes and fix them.",
  },
  {
    question: "Can I draw by hand too?",
    answer:
      "Yes. Pencil, fill, line, rectangle, eyedropper, layers, onion skin and a timeline. Your strokes and the agent's share one history.",
  },
  {
    question: "What does it export?",
    answer:
      "PNG frames, sprite sheets with a JSON of frames, durations and tags in Aseprite's layout, and looping GIFs. Exports you keep re-run with motif export.",
  },
  {
    question: "Where is my work stored?",
    answer:
      "In a .motif folder inside your project, as plain JSON. Nothing is stored anywhere else.",
  },
];

export function Faq() {
  return (
    <section
      id="faq"
      className="mx-auto max-w-[1200px] scroll-mt-20 px-5 py-24 md:px-8 md:py-32"
    >
      <div className="grid gap-12 lg:grid-cols-[minmax(0,4fr)_minmax(0,7fr)]">
        <Reveal>
          <h2 className="text-[34px] font-semibold leading-[1.08] tracking-[-0.03em] md:text-[44px]">
            Questions
          </h2>
        </Reveal>
        <Reveal delay={0.05}>
          <div className="divide-y divide-line border-y border-line">
            {QUESTIONS.map(({ question, answer }) => (
              <details key={question} className="faq group">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-6 py-5 text-[16.5px] font-medium">
                  {question}
                  <Plus
                    size={18}
                    strokeWidth={1.75}
                    className="shrink-0 text-muted transition-transform duration-300 group-open:rotate-45"
                  />
                </summary>
                <p className="max-w-[62ch] pb-6 pr-10 text-[15px] leading-relaxed text-muted">
                  {answer}
                </p>
              </details>
            ))}
          </div>
        </Reveal>
      </div>
    </section>
  );
}
