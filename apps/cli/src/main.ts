import { ensureDaemon, findDaemon } from "./mcp-proxy/find-daemon";
import { runStdioProxy } from "./mcp-proxy/stdio-proxy";
import { createProjectFileAccess } from "./project/project-file-access";
import { createProjectFiles } from "./project/project-files";
import { runExports } from "./project/run-exports";
import { DEFAULT_PORT, serve } from "./serve/serve";

const USAGE = `Usage: motif <command>

  serve [--port <n>]   Run this project's Motif daemon and print the editor URL.
  mcp                  MCP server over stdio for coding agents. Starts the daemon if needed.
  stop                 Stop this project's daemon.
  export [<path>...]   Write the document's remembered exports (or only those paths).
                       Needs no daemon, so it works in build scripts and CI.

The project is the current directory; its document lives in ./.motif/`;

// stdout belongs to the MCP protocol when running `motif mcp`, so all logging goes to stderr.
const log = (message: string): void => {
  process.stderr.write(`${message}\n`);
};

async function main(argv: string[]): Promise<number> {
  const [command, ...rest] = argv;
  const projectDirectory = process.cwd();
  const files = createProjectFiles(projectDirectory);

  switch (command) {
    case "serve": {
      const portFlag = rest.indexOf("--port");
      const port = portFlag >= 0 ? Number(rest[portFlag + 1]) : DEFAULT_PORT;
      if (!Number.isInteger(port) || port < 0 || port > 65535) {
        log(
          `--port needs a number from 0 to 65535; got "${rest[portFlag + 1]}".`,
        );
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
      const daemon = await ensureDaemon(files, projectDirectory);
      await runStdioProxy(daemon, log);
      return 0;
    }
    case "export": {
      // A running daemon may hold edits newer than the last autosave.
      const running = await findDaemon(files);
      if (running) {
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
