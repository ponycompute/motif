import animation from "../../../../skills/motif/references/animation.md" with {
  type: "text",
};
import gameEngines from "../../../../skills/motif/references/game-engines.md" with {
  type: "text",
};
import tilesets from "../../../../skills/motif/references/tilesets.md" with {
  type: "text",
};
import motifSkill from "../../../../skills/motif/SKILL.md" with {
  type: "text",
};
import restoreSkill from "../../../../skills/motif-restore/SKILL.md" with {
  type: "text",
};
import { commandLine, type Launcher } from "./launcher";

/**
 * The agent skills in the repository's skills/ folder, by path inside an agent's skills
 * folder. They are bundled into the CLI and the desktop app, so installing needs no network.
 */
export const SKILL_FILES: Readonly<Record<string, string>> = {
  "motif/SKILL.md": motifSkill,
  "motif/references/animation.md": animation,
  "motif/references/game-engines.md": gameEngines,
  "motif/references/tilesets.md": tilesets,
  "motif-restore/SKILL.md": restoreSkill,
};

/** A Motif command as the skills write it: at the start of a line or of a code span. */
const MOTIF_COMMAND =
  /(^|`)motif (?=(?:install|serve|export|restore|stop)\b)/gm;

/** A skill file with its commands written the way this user runs Motif. */
export function skillFor(content: string, launcher: Launcher): string {
  return content.replace(MOTIF_COMMAND, `$1${commandLine(launcher)} `);
}
