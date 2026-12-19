import { homedir } from "node:os";
import path from "node:path";
import {
  type AgentName,
  INSTALLED_LAUNCHER,
  installAgent,
} from "@motif/cli/install";
import { type BrowserWindow, dialog, type MessageBoxOptions } from "electron";
import { displayPath } from "../projects/recent-projects";
import { describeInstall } from "./install-summary";

/** Writes the agent's MCP config for the project and tells the user what changed. */
export async function connectAgent(
  agent: AgentName,
  projectDirectory: string,
  parent: BrowserWindow | undefined,
): Promise<void> {
  const result = await installAgent(agent, {
    projectDirectory,
    // An app opened from the Dock does not see shell variables, so CODEX_HOME applies only
    // when Motif was started from a terminal.
    homeDirectory: homedir(),
    codexHome: process.env.CODEX_HOME ?? path.join(homedir(), ".codex"),
    // The agent, not this app, runs the command, from its own shell with the user's PATH.
    // Until Motif is published, the motif command comes from a local install.
    launcher: INSTALLED_LAUNCHER,
  });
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
