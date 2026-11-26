import { expect, test } from "bun:test";
import { navigationAction } from "./navigation";

const origin = "http://127.0.0.1:4747";

test("stays on the editor's own origin", () => {
  expect(navigationAction("http://127.0.0.1:4747/?token=abc", origin)).toBe(
    "stay",
  );
});

test("sends web links to the default browser", () => {
  expect(navigationAction("https://example.com/docs", origin)).toBe(
    "open-externally",
  );
  expect(navigationAction("mailto:hello@example.com", origin)).toBe(
    "open-externally",
  );
  expect(navigationAction("http://localhost:4747/", origin)).toBe(
    "open-externally",
  );
  expect(navigationAction("http://127.0.0.1:5000/", origin)).toBe(
    "open-externally",
  );
});

test("blocks other schemes and malformed URLs", () => {
  expect(navigationAction("file:///etc/passwd", origin)).toBe("block");
  expect(navigationAction("javascript:alert(1)", origin)).toBe("block");
  expect(navigationAction("vscode://open", origin)).toBe("block");
  expect(navigationAction("not a url", origin)).toBe("block");
});
