import claudeIcon from "@lobehub/icons-static-svg/icons/claude-color.svg";
import cursorIcon from "@lobehub/icons-static-svg/icons/cursor.svg";
import geminiIcon from "@lobehub/icons-static-svg/icons/gemini-color.svg";
import openaiIcon from "@lobehub/icons-static-svg/icons/openai.svg";
import { type AgentBrand, agentBrand } from "@motif/session";
import { Bot } from "lucide-react";

/** LobeHub's logos. The single-colour ones take the text colour, so they show on any background. */
const LOGOS: Record<AgentBrand, { src: string; mono: boolean }> = {
  claude: { src: claudeIcon, mono: false },
  openai: { src: openaiIcon, mono: true },
  cursor: { src: cursorIcon, mono: true },
  gemini: { src: geminiIcon, mono: false },
};

/** The logo of the agent that made an edit, or a robot for one Motif does not know. */
export function AgentIcon({
  name,
  size = 13,
}: {
  name: string;
  size?: number;
}) {
  const brand = agentBrand(name);
  if (!brand) {
    return <Bot size={size} strokeWidth={2} aria-hidden />;
  }
  const { src, mono } = LOGOS[brand];
  if (mono) {
    return (
      <span
        aria-hidden
        className="agent-logo"
        style={{
          width: size,
          height: size,
          maskImage: `url("${src}")`,
          WebkitMaskImage: `url("${src}")`,
        }}
      />
    );
  }
  return <img src={src} alt="" width={size} height={size} />;
}
