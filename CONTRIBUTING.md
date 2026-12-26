# Contributing to Motif

Thanks for helping. For anything larger than a small fix, open an issue first so we can agree on the approach.

## Run it from source

You need [Bun](https://bun.sh) (CI uses 1.4.4) and Node.js 20 or newer. Rust is only needed if you change `packages/core/rust`.

```sh
git clone https://github.com/ponycompute/motif
cd motif
bun install
bun run build
```

| Command                 | What it does                                                               |
| ----------------------- | -------------------------------------------------------------------------- |
| `bun run install:local` | Installs the `motif` command, and Motif.app on a Mac. Run again to update  |
| `bun run desktop:dev`   | Runs the desktop app                                                       |
| `bun run landing:dev`   | Runs the website, with the live demo at `/try/`                            |
| `bun run test:rust`     | Tests the Rust core                                                        |
| `bun run build:wasm`    | Rebuilds the WebAssembly core after a change in Rust                       |

## Before you open a pull request

CI runs these, so run them first:

```sh
bun run check       # lint and formatting; bun run format fixes most of it
bun run typecheck
bun test
```

Add a test when you fix a bug or add a feature. If the change is visible, put a screenshot or GIF in the pull request.

## Where things live

| Path                | What is in it                                                         |
| ------------------- | --------------------------------------------------------------------- |
| `packages/core`     | The document model, drawing operations, history and analysis          |
| `packages/codecs`   | Reading and writing Aseprite, Pixelorama, PNG and GIF; grid restoring |
| `packages/session`  | Open documents, and the protocol the editor and agents share          |
| `packages/snapshot` | The screenshots and contact sheets agents see                         |
| `packages/mcp`      | The MCP server and its tools                                          |
| `apps/cli`          | The `motif` command                                                   |
| `apps/editor`       | The editor's interface                                                |
| `apps/desktop`      | The Mac app                                                           |
| `apps/landing`      | [motif.dievas.ai](https://motif.dievas.ai)                            |
| `skills`            | The skills `motif install` gives an agent                             |

More detail: [architecture and roadmap](docs/plan.md) (in Korean), [releasing the app](docs/releasing.md), [deploying the website](docs/landing-deploy.md).
