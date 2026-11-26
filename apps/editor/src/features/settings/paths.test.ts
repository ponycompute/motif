import { expect, test } from "bun:test";
import { shortPath } from "./paths";

test("shortPath", () => {
  expect(shortPath("/Users/me/game/.mcp.json", "/Users/me/game")).toBe(
    ".mcp.json",
  );
  expect(shortPath("/Users/me/.codex/config.toml", "/Users/me/game")).toBe(
    "~/.codex/config.toml",
  );
  expect(shortPath("/home/me/x")).toBe("~/x");
  expect(shortPath("/opt/motif")).toBe("/opt/motif");
});
