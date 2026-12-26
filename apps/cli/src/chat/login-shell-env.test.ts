import { expect, test } from "bun:test";
import { loginShellEnv, parseMarkedEnv } from "./login-shell-env";

test("reads the variables between the markers, whatever start-up files print", () => {
  const output =
    "Welcome back!\n__MOTIF_ENV__PATH=/opt/bin:/usr/bin\0KEY=a=b\0\0__MOTIF_ENV__\nbye";
  expect(parseMarkedEnv(output)).toEqual({
    PATH: "/opt/bin:/usr/bin",
    KEY: "a=b",
  });
  expect(parseMarkedEnv("no markers here")).toBeNull();
});

test.skipIf(process.platform === "win32")(
  "lays the shell's variables over this process's own",
  async () => {
    const env = await loginShellEnv(
      async () => "__MOTIF_ENV__PATH=/shell/bin\0__MOTIF_ENV__",
      { PATH: "/usr/bin", HOME: "/Users/sam" },
    );
    expect(env).toEqual({ PATH: "/shell/bin", HOME: "/Users/sam" });
  },
);

test.skipIf(process.platform === "win32")(
  "leaves out the variable that makes Electron apps run as Node.js",
  async () => {
    const env = await loginShellEnv(
      async () => "__MOTIF_ENV__A=1\0ELECTRON_RUN_AS_NODE=1\0__MOTIF_ENV__",
      { ELECTRON_RUN_AS_NODE: "1", HOME: "/Users/sam" },
    );
    expect(env).toEqual({ A: "1", HOME: "/Users/sam" });
  },
);

test.skipIf(process.platform === "win32")(
  "keeps this process's variables when the shell gives nothing",
  async () => {
    const env = await loginShellEnv(async () => "", { PATH: "/usr/bin" });
    expect(env).toEqual({ PATH: "/usr/bin" });
  },
);
