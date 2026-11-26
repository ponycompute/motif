import { homedir } from "node:os";
import path from "node:path";
import { type AgentName, installAgent } from "@motif/cli/install";
import { PACKAGE_NAME } from "@motif/cli/package-name";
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
    codexHome: process.env.CODEX_HOME ?? path.join(homedir(), ".codex"),
    packageName: PACKAGE_NAME,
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
