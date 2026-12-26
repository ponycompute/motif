import { findDaemon } from "@motif/cli/daemon";
import type { CommandInstaller } from "@motif/cli/ensure-command";
import { INSTALLED_LAUNCHER } from "@motif/cli/install";
import { createProjectFiles } from "@motif/cli/project-files";
import { serve } from "@motif/cli/serve";

export interface ProjectConnection {
  editorUrl: string;
  /** True when this app started the daemon, so it stops it when the project closes. */
  owned: boolean;
  /** Agents recently active on a daemon this app owns; always 0 for one it does not. */
  activeAgents(): number;
  /** Stops an owned daemon; leaves one that someone else started running. Safe to call twice. */
  close(): Promise<void>;
}

export interface ConnectOptions {
  projectDirectory: string;
  editorDirectory: string;
  /** Preferred port for a daemon this app starts; Motif's usual port when left out. */
  port?: number;
  /** The user's settings file, shared with daemons the CLI starts. */
  settingsFile?: string;
  /** Installs the app's motif command; left out when this copy of the app has none. */
  installCommand?: CommandInstaller;
  log: (message: string) => void;
}

/**
 * Uses the project's running daemon if there is one (an agent's `motif mcp` may have
 * started it), so the window and the agent edit the same document; otherwise starts one.
 */
export async function connectProject(
  options: ConnectOptions,
): Promise<ProjectConnection> {
  const running = await findDaemon(
    createProjectFiles(options.projectDirectory),
  );
  if (running) {
    return {
      editorUrl: `http://127.0.0.1:${running.port}/?token=${running.token}`,
      owned: false,
      activeAgents: () => 0,
      close: async () => {},
    };
  }
  // Agent configs name the installed motif command: the agent, not this app, runs it.
  const server = await serve({ ...options, launcher: INSTALLED_LAUNCHER });
  let closing: Promise<void> | null = null;
  return {
    editorUrl: server.editorUrl,
    owned: true,
    activeAgents: () => server.activeAgents(),
    close: () => {
      closing ??= server.close();
      return closing;
    },
  };
}
