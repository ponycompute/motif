import { expect, test } from "bun:test";
import { describeInstall, mcpCommand } from "./install-summary";

const shorten = (file: string) => file.replace("/Users/sam", "~");

test("lists the files written and what to do next", () => {
  const summary = describeInstall(
    "claude",
    {
      changed: ["/Users/sam/game/.mcp.json"],
      unchanged: ["/Users/sam/game/.claude/skills/motif/SKILL.md"],
      next: "Start Claude Code in this folder.",
    },
    shorten,
  );
  expect(summary.message).toBe("Claude Code is connected to Motif.");
  expect(summary.detail).toBe(
    [
      "Wrote:\n  ~/game/.mcp.json",
      "Already set up:\n  ~/game/.claude/skills/motif/SKILL.md",
      "Start Claude Code in this folder.",
    ].join("\n\n"),
  );
});

test("says so when nothing needed changing", () => {
  const summary = describeInstall(
    "codex",
    {
      changed: [],
      unchanged: ["/Users/sam/.codex/config.toml"],
      next: "Start Codex.",
    },
    shorten,
  );
  expect(summary.message).toBe("Codex was already connected to Motif.");
  expect(summary.detail).toBe(
    "Already set up:\n  ~/.codex/config.toml\n\nStart Codex.",
  );
});

test("builds the MCP command agents run", () => {
  expect(mcpCommand({ command: "motif", args: [] })).toBe("motif mcp");
  expect(mcpCommand({ command: "npx", args: ["-y", "motif-cli"] })).toBe(
    "npx motif-cli mcp",
  );
});
