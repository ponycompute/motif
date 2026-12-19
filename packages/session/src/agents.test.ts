import { expect, test } from "bun:test";
import { agentBrand, agentDisplayName } from "./agents";

test("MCP client names map to a brand and a readable name", () => {
  expect(agentBrand("claude-code")).toBe("claude");
  expect(agentDisplayName("claude-code")).toBe("Claude Code");
  expect(agentBrand("codex-mcp-client")).toBe("openai");
  expect(agentDisplayName("codex-mcp-client")).toBe("Codex");
  expect(agentBrand("cursor-vscode")).toBe("cursor");
  expect(agentDisplayName("cursor-vscode")).toBe("Cursor");
  expect(agentBrand("gemini-cli-mcp-client")).toBe("gemini");
  expect(agentDisplayName("gemini-cli-mcp-client")).toBe("Gemini CLI");
  expect(agentBrand("antigravity-client")).toBe("gemini");
  expect(agentDisplayName("antigravity-client")).toBe("Antigravity");
  // Already readable names stay as they are.
  expect(agentDisplayName("Claude Code")).toBe("Claude Code");
});

test("other clients keep their own name and get no logo", () => {
  expect(agentBrand("my-script")).toBeNull();
  expect(agentDisplayName("my-script")).toBe("my-script");
  // A Claude client that is not Claude Code keeps its name but shows the Claude logo.
  expect(agentDisplayName("claude-ai")).toBe("claude-ai");
  expect(agentBrand("claude-ai")).toBe("claude");
});
