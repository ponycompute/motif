# Motif

> Development: `bun install`, `bun run build`, `bun test`. The npm package is built into `apps/cli/dist` by `bun run build`; see `docs/plan.md` for the architecture and roadmap.
>
> Until the package is published, install from the repository with `bun run install:local`: it puts the `motif` command on your PATH (`npm install -g` of the packed CLI) and Motif.app in /Applications, and running it again updates both. Then use `motif install <agent>` in place of `npx motif-cli install <agent>` below; configs it writes start `motif mcp`.
>
> The landing page is in `apps/landing`: `bun run landing:dev` to work on it, `bun run landing:build` for a static site in `apps/landing/dist`. The download link and the commands it shows live in `apps/landing/src/site.ts`. It is live at https://motif.dievas.ai (a Cloudflare Worker serving static files), and Cloudflare deploys it when a change reaches `main`; see `docs/landing-deploy.md`. Its live demo (`/try/`, in an iframe) is the real editor running on an in-page session, with a scripted stand-in for the agent.
>
> The signed and notarized Motif .dmg is built by GitHub Actions when a `v*` tag is pushed; see `docs/releasing.md`.

A pixel-art and sprite-animation editor built for you and your coding agent together.

Your agent (Claude Code, Codex, Cursor, Gemini CLI) draws, animates and exports sprites through MCP. You watch the same canvas live in your browser, paint over it, and undo any of its steps. Everything stays on your machine, in your game's repository.

## Start in one click

In the Motif app, open **Settings → Agents** and press **Connect** next to your agent. That sets up all it needs: the `motif` command, its MCP config and Motif's skills. The command comes with the app, so it needs no Node.js and updates when the app does. macOS asks for your password only when your PATH has no folder of your own to put it in.

## Start in one line

Without the app, run this in your game project:

| Agent       | Command                        |
| ----------- | ------------------------------ |
| Claude Code | `npx motif-cli install claude` |
| Codex       | `npx motif-cli install codex`  |
| Cursor      | `npx motif-cli install cursor` |
| Gemini CLI  | `npx motif-cli install gemini` |

Then start your agent in that folder and ask for something, such as:

> Draw a 32x32 knight with a 6-colour palette, animate a 4-frame idle, and export it as a sprite sheet into assets/characters.

The agent tells you the editor URL so you can watch. To open it yourself, run `npx motif-cli serve`.

If you prefer your agent's own command: `claude mcp add motif -- npx -y motif-cli mcp` or `codex mcp add motif -- npx -y motif-cli mcp`.

## What the agent can do

- **See its work.** It gets enlarged screenshots with pixel coordinates, contact sheets of every frame with the changes between frames outlined, and an `analyze` report that catches stray pixels, identical frames and characters sliding when they should stand still.
- **Draw precisely.** Pixels are read and written as a text grid of palette indices. Shapes, fills, moves, flips and recolours are single steps.
- **Work where you point.** Select a region in the editor and say "fix this part". The agent only changes pixels inside your selection.
- **Stay undoable.** Every change is a labelled step in the activity list, attributed to you or to the agent. Revert any of them without losing what you painted afterwards.
- **Ship assets.** It exports PNGs, sprite sheets with Aseprite-style JSON, and GIFs into your project. Remembered exports re-run with `npx motif-cli export`, in a build script or CI too.
- **Open what you have.** It imports `.aseprite`, `.ase` and Pixelorama `.pxo` files with their layers, frames and tags, and PNGs: a single image, or a sprite sheet cut into frames by its `.json` frame data or by a frame size.
- **Clean up generated art.** An AI-generated or upscaled image of pixel art opens at its true resolution: Motif finds the uneven pixel grid, gives each cell one colour and merges noisy shades. A solid or painted-checkerboard background can be made transparent, and a generated GIF or animated PNG keeps its frames on one shared grid and palette. `motif restore in.png out.png` does the same from a script.
- **Take it elsewhere.** It exports `.aseprite` files with every layer, frame, tag and the palette, to keep working in Aseprite or anything that opens its files.

## Agent skills

`motif install` also gives your agent two [skills](https://agentskills.io): instructions it reads only when a task calls for them.

| Skill                                            | What it teaches the agent                                                                                                |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------ |
| [`motif`](skills/motif/SKILL.md)                 | Matching your game's art, drawing in passes and checking them, animating, tilesets, and loading the exports in an engine |
| [`motif-restore`](skills/motif-restore/SKILL.md) | Turning AI-generated or upscaled pixel art back into real pixels, and judging the result                                 |

They go in `~/.claude/skills` for Claude Code, `~/.agents/skills` for Codex, and the project's `.agents/skills` for Cursor and Gemini CLI. Run `motif install` again after updating Motif to update them. For another agent that reads skills, `npx skills add ponycompute/motif` installs them; connect the MCP server in that agent's own settings.

## Commands

```
motif install <claude|cursor|codex|gemini>   Connect an agent to Motif, with its skills
motif serve [--port <n>]                     Run the editor for this project
motif mcp                                    MCP server over stdio (what agents run)
motif export [<path>...]                     Write remembered exports, no editor needed
motif restore <in.png|.gif> [<out>]          Restore pixel art drawn larger to 1 pixel per pixel
motif stop                                   Stop this project's background editor
```

Every command takes `--project <dir>` (or `MOTIF_PROJECT`). The default is the current directory. Motif keeps the open documents in `<project>/.motif/`, one file per tab in `documents/` and their order in `tabs.json`; commit those if you want the source art in git. A project from before tabs has a single `document.json`, which opens as the first tab. A `.gitignore` there already keeps out the local access token.

## Requirements

Node.js 20 or newer, except for the `motif` command the Mac app installs, which brings its own. The editor runs in any modern browser at `http://127.0.0.1`. It only listens on your machine and needs a per-session token.

## License

MIT. See [LICENSE](LICENSE).
