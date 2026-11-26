import { expect, test } from "bun:test";
import { PassThrough } from "node:stream";
import { runStdioProxy } from "./stdio-proxy";

test("the proxy ends when the agent closes stdin", async () => {
  const input = new PassThrough();
  const output = new PassThrough();
  const running = runStdioProxy(
    () => Promise.reject(new Error("no daemon in this test")),
    () => {},
    { input, output },
  );
  input.end();
  const outcome = await Promise.race([
    running.then(() => "ended"),
    new Promise((resolve) => setTimeout(() => resolve("still running"), 2000)),
  ]);
  expect(outcome).toBe("ended");
});
