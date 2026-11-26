import { expect, test } from "bun:test";
import { editorUrlForWindow, fullScreenScript } from "./title-bar";

test("only macOS windows ask the editor for an inset title bar", () => {
  const url = "http://127.0.0.1:4747/?token=abc";
  expect(editorUrlForWindow(url, "darwin")).toBe(
    "http://127.0.0.1:4747/?token=abc&titlebar=inset",
  );
  expect(editorUrlForWindow(url, "win32")).toBe(url);
  expect(editorUrlForWindow(url, "linux")).toBe(url);
});

test("the full-screen script passes a boolean", () => {
  expect(fullScreenScript(true)).toContain("detail: true");
});
