<div align="center">

<img src=".github/assets/icon.png" width="96" alt="Motif icon" />

# Motif

**Pixel art for your game, drawn with your coding agent.**

A full sprite editor that Claude Code, Codex, Cursor and Gemini CLI can use too.<br />
You share one live canvas: watch them draw, paint over it, undo any step.

[![Release](https://img.shields.io/github/v/release/ponycompute/motif?color=b98af5)](https://github.com/ponycompute/motif/releases/latest)
[![CI](https://github.com/ponycompute/motif/actions/workflows/ci.yml/badge.svg)](https://github.com/ponycompute/motif/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-6abe30)](LICENSE)

[**Try it in your browser**](https://motif.dievas.ai) · [**Download for macOS**](https://github.com/ponycompute/motif/releases/latest/download/Motif-mac-arm64.dmg) · [Quick start](#quick-start) · [Questions](#questions)

<img src=".github/assets/demo.gif" width="860" alt="An agent draws a slime in the Motif editor, makes its eyes bigger, lays grass tiles under it and animates a four-frame idle. Every step shows up in the activity list." />

<sub>The real editor, recorded from the demo on <a href="https://motif.dievas.ai">motif.dievas.ai</a>. The agent in the demo follows a script; yours will not.</sub>

</div>

## Why Motif

Coding agents can write your game, but they draw blind. Motif gives them a canvas they can see, and keeps you in charge of it.

- **The agent checks its own work.** It gets enlarged screenshots with pixel coordinates, contact sheets with every change outlined, and an `analyze` report that catches stray pixels, identical frames and sliding feet.
- **You work on the same canvas, live.** Every edit has a name and an author. Revert one of the agent's steps, or everything it did for a request, and keep what you painted after it.
- **It stays in your repo.** Everything runs on your machine, with no account. Documents are plain JSON in `.motif/`, next to your game.

## Start from a generated image

Generated sprites look good until you zoom in, or ask for one small change. Motif turns them into real pixels, so you and your agent can edit and animate them.

<img src=".github/assets/compare.png" alt="A knight from ChatGPT has 30,507 colours and uneven blocks, and recolouring its plume changed 34% of the rest. Opened in Motif, the same knight has 16 colours on a 32 by 32 canvas, and recolouring its plume changed only the plume." />

<img src=".github/assets/compare-idle.gif" alt="Two four-frame idle animations side by side. ChatGPT's helmet is redrawn between frames; the one animated in Motif moves by exactly one pixel." />

In the editor, open the picture as an AI image. From a terminal: `motif restore knight.png sprite.png --transparent`.

## Quick start

### Mac app (Apple silicon)

1. [Download Motif](https://github.com/ponycompute/motif/releases/latest/download/Motif-mac-arm64.dmg) and open your game's folder in it.
2. Open **Settings → Agents** and press **Connect** next to your agent. This sets up the `motif` command, the MCP config and Motif's skills. You do not need Node.js.
3. Start your agent in that folder and ask for something:

> Draw a 32x32 knight with a 6-colour palette, animate a 4-frame idle, and export it as a sprite sheet into assets/characters.

### npm (Windows, Linux, Intel Macs)

You need Node.js 20 or newer. The same editor opens in your browser.

```sh
npm install -g motif-cli
```

Then, in your game's folder:

```sh
motif install claude   # or codex, cursor, gemini
motif serve            # prints the editor's address; open it in your browser
```

Any other agent that can use an MCP server works too: point it at `motif mcp`.

## What you can do with it

<table>
  <tr>
    <td width="33%" valign="top">
      <img src=".github/assets/point.png" alt="A slime with its eyes selected and the request: make these bigger" /><br />
      <b>Point, then ask</b><br />
      Select a region and say what to change. The agent only touches the pixels inside it.
    </td>
    <td width="33%" valign="top">
      <img src=".github/assets/undo.png" alt="An activity list with edits by Claude Code, Codex and you, one of them reverted" /><br />
      <b>Take back any one step</b><br />
      Revert a single edit, yours or an agent's, and keep everything drawn after it.
    </td>
    <td width="33%" valign="top">
      <img src=".github/assets/restore.png" alt="A noisy 178 by 141 image of a slime restored to 20 by 15 pixels and 8 colours" /><br />
      <b>Rescue AI images</b><br />
      Motif finds the real pixel grid of a generated image, cleans the colours and clears the background.
    </td>
  </tr>
  <tr>
    <td width="33%" valign="top">
      <img src=".github/assets/onion.png" alt="A hopping slime with the frames before and after showing through in red and blue" /><br />
      <b>Animate</b><br />
      A real timeline with onion skin, tags, linked cels and a duration for every frame.
    </td>
    <td width="33%" valign="top">
      <img src=".github/assets/tiles.png" alt="A small level built from grass and brick tiles" /><br />
      <b>Build levels from tiles</b><br />
      Redraw one tile and it changes everywhere it is used. Tiles can be flipped and turned.
    </td>
    <td width="33%" valign="top">
      <img src=".github/assets/sheets.png" alt="A sprite sheet of six frames with its JSON frame data" /><br />
      <b>Ship to your engine</b><br />
      PNGs, GIFs and sprite sheets with Aseprite-style JSON, for Godot, Unity, GameMaker or Bevy.
    </td>
  </tr>
</table>

It is a complete editor without an agent as well: brushes, dithered gradients, shading ink, lasso and magic wand, layer groups, 19 blend modes, nine-slice panels, and indexed, RGB and grayscale colour.

**Opens** `.aseprite`, `.ase`, `.pxo` (Pixelorama), PNG, sprite sheets and GIF. **Saves** `.aseprite`, PNG, sprite sheet + JSON and GIF.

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

## Questions

<details>
<summary><b>Can I move between Motif and Aseprite?</b></summary>

Yes. Motif opens `.aseprite` files and exports them with every layer, group, frame, tag, slice and tilemap, so you can carry on in either. You do not need Aseprite to use Motif.

</details>

<details>
<summary><b>Does my agent have to be good at art?</b></summary>

It helps to describe the style you want. Motif shows the agent screenshots, contact sheets and an analysis of its frames, so it can see its mistakes and fix them.

</details>

<details>
<summary><b>Does Motif upload anything?</b></summary>

No. The editor and your agent talk over `127.0.0.1` with a per-session token. What your agent sends to its own model provider is up to that agent.

</details>

## Contributing

Bug reports, sprites that came out wrong and pull requests are all welcome. [CONTRIBUTING.md](CONTRIBUTING.md) shows how to run Motif from source and where things live.

If Motif drew something for your game, a star helps other game developers find it.

## License

[MIT](LICENSE)
