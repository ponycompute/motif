import { homedir } from "node:os";
import path from "node:path";
import {
  type CommandInstaller,
  ensureMotifCommand,
} from "@motif/cli/ensure-command";
import {
  type AgentName,
  INSTALLED_LAUNCHER,
  installAgent,
} from "@motif/cli/install";
import { type BrowserWindow, dialog, type MessageBoxOptions } from "electron";
import { displayPath } from "../projects/recent-projects";
import { describeInstall } from "./install-summary";

/** Gives the agent the motif command, its MCP config and Motif's skills, and tells the user what changed. */
export async function connectAgent(
  agent: AgentName,
  projectDirectory: string,
  parent: BrowserWindow | undefined,
  installCommand: CommandInstaller | undefined,
): Promise<void> {
  const command = installCommand && (await ensureMotifCommand(installCommand));
  const result = await installAgent(agent, {
    projectDirectory,
    // An app opened from the Dock does not see shell variables, so CODEX_HOME applies only
    // when Motif was started from a terminal.
    homeDirectory: homedir(),
    codexHome: process.env.CODEX_HOME ?? path.join(homedir(), ".codex"),
    // The agent, not this app, runs the command, from its own shell with the user's PATH.
    launcher: INSTALLED_LAUNCHER,
  });
  if (command) {
    result.changed.unshift(command);
  }
  const { message, detail } = describeInstall(agent, result, (file) =>
    displayPath(file, homedir()),
  );
  const box: MessageBoxOptions = {
    type: "info",
    message,
    detail,
    buttons: ["OK"],
  };
  await (parent
    ? dialog.showMessageBox(parent, box)
    : dialog.showMessageBox(box));
}
