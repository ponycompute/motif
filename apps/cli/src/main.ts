import { homedir } from "node:os";
import path from "node:path";
import {
  AGENTS,
  type AgentName,
  installAgent,
  launcherFor,
} from "./install/install-agent";
import { PACKAGE_NAME, VERSION } from "./install/package-name";
import { ensureDaemon, findDaemon } from "./mcp-proxy/find-daemon";
import { runStdioProxy } from "./mcp-proxy/stdio-proxy";
import { createProjectFileAccess } from "./project/project-file-access";
import { createProjectFiles } from "./project/project-files";
import {
  describeRestore,
  parseSize,
  restoreImage,
} from "./project/restore-image";
import { runExports } from "./project/run-exports";
import { DEFAULT_PORT, serve } from "./serve/serve";

const USAGE = `Motif ${VERSION}: a pixel-art and sprite-animation editor for you and your coding agent.

Usage: motif <command> [--project <dir>]

  install <agent>      Connect a coding agent to Motif: ${AGENTS.join(", ")}.
  serve [--port <n>]   Run this project's Motif daemon and print the editor URL.
  mcp                  MCP server over stdio for coding agents. Starts the daemon if needed.
  export [<path>...]   Write the document's remembered exports (or only those paths).
                       Needs no daemon, so it works in build scripts and CI.
  restore <in.png|.gif> [<out>]
                       Bring pixel art drawn larger than its pixels (an AI-generated
                       image, an upscaled screenshot) back to one pixel per art pixel.
                       A GIF or animated PNG keeps its frames, on one grid and palette.
                       Writes <out> (.png, .gif, .aseprite or .ase), or else the project's
                       document. Options: --pixel-size <n>, --size <w>x<h>,
                       --max-colors <n>, --transparent (clear a solid or checkerboard background),
                       --sheet <w>x<h> (frame size in the image, for animations;
                       every frame shares one grid and palette), --frames <n>, --json.
                       Exits with 3 when the grid was faint.
  stop                 Stop this project's daemon.

The project is the current directory unless --project or MOTIF_PROJECT says otherwise.
Its document lives in <project>/.motif/.`;

// stdout belongs to the MCP protocol when running `motif mcp`, so all logging goes to stderr.
const log = (message: string): void => {
  process.stderr.write(`${message}\n`);
};

/** Removes `--name value` from argv and returns the value. */
function takeOption(argv: string[], name: string): string | undefined {
  const index = argv.indexOf(name);
  if (index < 0) {
    return undefined;
  }
  const [, value] = argv.splice(index, 2);
  if (value === undefined || value.startsWith("--")) {
    throw new Error(`${name} needs a value.`);
  }
  return value;
}

async function main(argv: string[]): Promise<number> {
  const args = [...argv];
  const projectOption =
    takeOption(args, "--project") ?? process.env.MOTIF_PROJECT;
  const projectDirectory = path.resolve(projectOption ?? process.cwd());
  const [command, ...rest] = args;
  const files = createProjectFiles(projectDirectory);

  switch (command) {
    case "serve": {
      const portOption = takeOption(rest, "--port");
      const port = portOption === undefined ? DEFAULT_PORT : Number(portOption);
      if (!Number.isInteger(port) || port < 0 || port > 65535) {
        log(`--port needs a number from 0 to 65535; got "${portOption}".`);
        return 2;
      }
      const running = await findDaemon(files);
      if (running) {
        log(
          `Motif is already running for this project: http://127.0.0.1:${running.port}/?token=${running.token}`,
        );
        return 0;
      }
      const server = await serve({ projectDirectory, port, log });
      log(`Motif is running for ${projectDirectory}`);
      log(`Editor: ${server.editorUrl}`);
      const shutdown = (): void => {
        server.close().then(() => process.exit(0));
      };
      process.on("SIGINT", shutdown);
      process.on("SIGTERM", shutdown);
      return new Promise<number>(() => {});
    }
    case "mcp": {
      // Started up front so that a broken setup shows up when the agent connects.
      await ensureDaemon(files, projectDirectory);
      await runStdioProxy(() => ensureDaemon(files, projectDirectory), log);
      return 0;
    }
    case "install": {
      const agent = rest[0] as AgentName | undefined;
      if (!agent || !AGENTS.includes(agent)) {
        log(
          `Say which agent to connect: motif install <${AGENTS.join(" | ")}>`,
        );
        return 2;
      }
      const result = await installAgent(agent, {
        projectDirectory,
        homeDirectory: homedir(),
        codexHome: process.env.CODEX_HOME ?? path.join(homedir(), ".codex"),
        launcher: launcherFor({
          scriptPath: process.argv[1] ?? "",
          env: process.env,
          packageName: PACKAGE_NAME,
        }),
      });
      for (const file of result.changed) {
        log(`Wrote ${file}`);
      }
      for (const file of result.unchanged) {
        log(`Already set up: ${file}`);
      }
      log(result.next);
      return 0;
    }
    case "export": {
      // A running daemon may hold edits newer than the last autosave.
      if (await findDaemon(files)) {
        await new Promise((resolve) => setTimeout(resolve, 400));
      }
      const lines = await runExports(
        files,
        createProjectFileAccess(projectDirectory),
        rest,
      );
      for (const line of lines) {
        log(`Wrote ${line}`);
      }
      return 0;
    }
    case "restore": {
      const pixelSizeOption = takeOption(rest, "--pixel-size");
      const sizeOption = takeOption(rest, "--size");
      const maxColorsOption = takeOption(rest, "--max-colors");
      const sheetOption = takeOption(rest, "--sheet");
      const framesOption = takeOption(rest, "--frames");
      const takeFlag = (name: string): boolean => {
        const index = rest.indexOf(name);
        if (index >= 0) {
          rest.splice(index, 1);
        }
        return index >= 0;
      };
      const json = takeFlag("--json");
      const transparentBackground = takeFlag("--transparent");
      const [input, output, ...extra] = rest;
      if (!input || extra.length > 0) {
        log(
          "Usage: motif restore <in.png|.gif> [<out.png|.gif|.aseprite>] [--pixel-size <n>] [--size <w>x<h>] [--max-colors <n>] [--transparent] [--sheet <w>x<h> [--frames <n>]] [--json]",
        );
        return 2;
      }
      const size =
        sizeOption === undefined ? undefined : parseSize(sizeOption, "--size");
      const frame =
        sheetOption === undefined
          ? undefined
          : parseSize(sheetOption, "--sheet");
      const number = (name: string, value: string | undefined) => {
        if (value === undefined) {
          return undefined;
        }
        const parsed = Number(value);
        if (!Number.isFinite(parsed)) {
          throw new Error(`${name} needs a number; got "${value}".`);
        }
        return parsed;
      };
      const { report, exitCode } = await restoreImage(
        {
          input,
          output,
          options: {
            pixelSize: number("--pixel-size", pixelSizeOption),
            targetWidth: size?.width,
            targetHeight: size?.height,
            maxColors: number("--max-colors", maxColorsOption),
            transparentBackground,
          },
          sheet: frame && {
            frameWidth: frame.width,
            frameHeight: frame.height,
            frameCount: number("--frames", framesOption),
          },
        },
        {
          workingDirectory: process.cwd(),
          files,
          daemonRunning: (await findDaemon(files)) !== null,
        },
      );
      if (json) {
        process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
      } else {
        for (const line of describeRestore(report)) {
          log(line);
        }
      }
      return exitCode;
    }
    case "stop": {
      const running = await findDaemon(files);
      if (!running) {
        log("No Motif daemon is running for this project.");
        return 0;
      }
      process.kill(running.pid, "SIGTERM");
      log(`Stopped the Motif daemon (pid ${running.pid}).`);
      return 0;
    }
    case "--version":
    case "-v":
      log(VERSION);
      return 0;
    default:
      log(USAGE);
      return command === undefined || command === "help" || command === "--help"
        ? 0
        : 2;
  }
}

main(process.argv.slice(2)).then(
  (code) => process.exit(code),
  (error: unknown) => {
    log(error instanceof Error ? error.message : String(error));
    process.exit(1);
  },
);
