import { Plus } from "@motif/editor/pixel-icons";

const QUESTIONS = [
  {
    question: "Which agents work with Motif?",
    answer:
      "Any agent that can use an MCP server. One command sets up Claude Code, Codex, Cursor or Gemini CLI; for anything else, point it at motif mcp.",
  },
  {
    question: "Can I use it without an agent?",
    answer:
      "Yes. It is a complete sprite editor: brushes, gradients, selections, layers and groups, a timeline with onion skin and tags, tilemaps and exports. An agent is one more pair of hands.",
  },
  {
    question: "Does my agent have to be good at art?",
    answer:
      "It helps to describe the style you want. Motif shows the agent enlarged screenshots, contact sheets and an analysis of its frames, so it can see its mistakes and fix them.",
  },
  {
    question: "Can I move between Motif and Aseprite?",
    answer:
      "Yes. Motif opens .aseprite files and exports them with every layer, group, frame, tag, slice and tilemap, so you can carry on in either.",
  },
  {
    question: "Does it run on Windows or Linux?",
    answer:
      "The desktop app is for Macs with Apple silicon. Elsewhere, install the motif command with npm install -g motif-cli and run motif serve: the same editor opens in your browser.",
  },
];

export function Faq() {
  return (
    <section id="faq" className="border-t border-line bg-surface">
      <div className="mx-auto grid max-w-[1240px] gap-10 px-5 py-20 sm:px-8 lg:grid-cols-[minmax(0,4fr)_minmax(0,7fr)]">
        <h2 className="font-pixel text-[34px] leading-[1.08] sm:text-[46px]">
          Questions
        </h2>
        <div className="border-t border-line">
          {QUESTIONS.map(({ question, answer }) => (
            <details key={question} className="faq group border-b border-line">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-6 py-4 font-pixel text-[20px]">
                {question}
                <Plus
                  size={24}
                  className="shrink-0 transition-transform group-open:rotate-45"
                />
              </summary>
              <p className="max-w-[64ch] pb-6 pr-10 text-[15.5px] leading-relaxed text-muted">
                {answer}
              </p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}
