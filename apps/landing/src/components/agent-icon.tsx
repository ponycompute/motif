import claudeIcon from "@lobehub/icons-static-svg/icons/claude-color.svg";
import cursorIcon from "@lobehub/icons-static-svg/icons/cursor.svg";
import geminiIcon from "@lobehub/icons-static-svg/icons/gemini-color.svg";
import openaiIcon from "@lobehub/icons-static-svg/icons/openai.svg";

export type AgentLogo = "claude" | "openai" | "cursor" | "gemini";

/** LobeHub's logos, as the editor's activity list shows them. Single-colour ones take the text colour. */
const LOGOS: Record<AgentLogo, { src: string; mono: boolean }> = {
  claude: { src: claudeIcon, mono: false },
  openai: { src: openaiIcon, mono: true },
  cursor: { src: cursorIcon, mono: true },
  gemini: { src: geminiIcon, mono: false },
};

export function AgentIcon({
  logo,
  size = 13,
}: {
  logo: AgentLogo;
  size?: number;
}) {
  const { src, mono } = LOGOS[logo];
  if (mono) {
    return (
      <span
        aria-hidden
        className="inline-block bg-current [mask-position:center] [mask-repeat:no-repeat] [mask-size:contain]"
        style={{ width: size, height: size, maskImage: `url("${src}")` }}
      />
    );
  }
  return <img src={src} alt="" width={size} height={size} />;
}
