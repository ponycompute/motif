import { spawn } from "node:child_process";
import { Readable, Writable } from "node:stream";
import { ndJsonStream } from "@agentclientprotocol/sdk";
import type { ChatAgent } from "@motif/session";
import { agentCommand } from "./agent-commands";
import type { AgentLink, LaunchAgent } from "./chat-host";
import { loginShellEnv } from "./login-shell-env";

const STDERR_KEPT = 4000;

export interface LauncherOptions {
  projectDirectory: string;
  /** Read at each start, so a changed setting applies to the next chat. */
  claudeSubscription(): Promise<boolean>;
  log?: (message: string) => void;
}

/** Starts agents as child processes in the project folder, with the user's shell environment. */
export function createAgentLauncher(options: LauncherOptions): LaunchAgent {
  let env: Promise<NodeJS.ProcessEnv> | null = null;
  return async (agent: ChatAgent): Promise<AgentLink> => {
    env ??= loginShellEnv();
    const spec = agentCommand(agent, {
      claudeSubscription: await options.claudeSubscription(),
    });
    const windows = process.platform === "win32";
    const child = spawn(spec.command, spec.args, {
      cwd: options.projectDirectory,
      env: await env,
      stdio: ["pipe", "pipe", "pipe"],
      // Its own process group, so stopping it also stops what npx started.
      detached: !windows,
      shell: windows,
      windowsHide: true,
    });
    await new Promise<void>((resolve, reject) => {
      child.once("spawn", resolve);
      child.once("error", (error: NodeJS.ErrnoException) =>
        reject(
          error.code === "ENOENT"
            ? new Error(
                `Motif could not find the ${spec.command} command. ${spec.install}`,
              )
            : error,
        ),
      );
    });
    let stderr = "";
    child.stderr.on("data", (chunk: Buffer) => {
      stderr = (stderr + chunk.toString("utf8")).slice(-STDERR_KEPT);
    });
    const exited = new Promise<string>((resolve) =>
      child.once("exit", () => resolve(stderr)),
    );
    // A write after the agent exits would otherwise be an unhandled error.
    child.stdin.on("error", () => {});
    options.log?.(`Started ${spec.command} ${spec.args.join(" ")}`);
    return {
      target: ndJsonStream(
        Writable.toWeb(child.stdin) as WritableStream<Uint8Array>,
        Readable.toWeb(child.stdout) as ReadableStream<Uint8Array>,
      ),
      exited,
      kill() {
        if (child.exitCode !== null || child.signalCode !== null) {
          return;
        }
        try {
          if (!windows && child.pid) {
            process.kill(-child.pid, "SIGTERM");
            return;
          }
        } catch {}
        child.kill();
      },
      loginHelp: spec.login,
    };
  };
}
