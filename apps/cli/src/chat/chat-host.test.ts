import { expect, test } from "bun:test";
import { agent, type McpServer, RequestError } from "@agentclientprotocol/sdk";
import type { ChatEvent, ChatState } from "@motif/session";
import { type AgentLink, createChatHost } from "./chat-host";

const MCP: McpServer = {
  type: "http",
  name: "motif",
  url: "http://127.0.0.1:1/mcp",
  headers: [],
};

/** An in-process ACP agent: answers by echoing, after asking to use a tool when told to. */
function fakeAgent(
  options: { authRequired?: boolean; seen?: { mcp: McpServer[] } } = {},
) {
  let ended: (stderr: string) => void = () => {};
  const app = agent({ name: "fake" })
    .onRequest("initialize", () => ({
      protocolVersion: 1,
      agentCapabilities: { mcpCapabilities: { http: true } },
    }))
    .onRequest("session/new", ({ params }) => {
      if (options.authRequired) {
        throw RequestError.authRequired();
      }
      if (options.seen) {
        options.seen.mcp = params.mcpServers;
      }
      return { sessionId: "s1" };
    })
    .onRequest("session/prompt", async ({ params, client }) => {
      const first = params.prompt[0];
      const text = first?.type === "text" ? first.text : "";
      if (text.includes("draw")) {
        await client.notify("session/update", {
          sessionId: "s1",
          update: {
            sessionUpdate: "tool_call",
            toolCallId: "t1",
            title: "draw_rect",
            kind: "edit",
            status: "pending",
          },
        });
        const answer = await client.request("session/request_permission", {
          sessionId: "s1",
          toolCall: { toolCallId: "t1", title: "draw_rect" },
          options: [
            { optionId: "yes", name: "Allow", kind: "allow_once" },
            { optionId: "no", name: "Reject", kind: "reject_once" },
          ],
        });
        const allowed =
          answer.outcome.outcome === "selected" &&
          answer.outcome.optionId === "yes";
        await client.notify("session/update", {
          sessionId: "s1",
          update: {
            sessionUpdate: "tool_call_update",
            toolCallId: "t1",
            status: allowed ? "completed" : "failed",
          },
        });
      }
      for (const piece of ["You said: ", text]) {
        await client.notify("session/update", {
          sessionId: "s1",
          update: {
            sessionUpdate: "agent_message_chunk",
            content: { type: "text", text: piece },
          },
        });
      }
      return { stopReason: "end_turn" as const };
    });
  const link: AgentLink = {
    target: app,
    exited: new Promise((resolve) => {
      ended = resolve;
    }),
    kill: () => ended(""),
    loginHelp: "Sign in first.",
  };
  return { link, exit: (stderr: string) => ended(stderr) };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 10));

function host(link: AgentLink | Error) {
  const seenMcp: boolean[] = [];
  const chat = createChatHost({
    projectDirectory: "/games/knight",
    version: "9.9.9",
    launch: async () => {
      if (link instanceof Error) {
        throw link;
      }
      return link;
    },
    mcpServers: (http) => {
      seenMcp.push(http);
      return [MCP];
    },
  });
  const events: ChatEvent[] = [];
  chat.subscribe((event) => events.push(event));
  return { chat, events, seenMcp };
}

const texts = (state: ChatState) =>
  state.entries.map((entry) =>
    entry.kind === "tool"
      ? `tool ${entry.title} ${entry.status}`
      : `${entry.kind} ${entry.text}`,
  );

test("starts an agent with Motif's MCP server and streams its answer", async () => {
  const seen = { mcp: [] as McpServer[] };
  const { chat, seenMcp } = host(fakeAgent({ seen }).link);
  await chat.start("antigravity");
  expect(chat.state().status).toBe("ready");
  expect(chat.state().agent).toBe("antigravity");
  expect(seenMcp).toEqual([true]);
  expect(seen.mcp).toEqual([MCP]);

  await chat.send("hello");
  expect(chat.state().status).toBe("ready");
  expect(texts(chat.state())).toEqual(["user hello", "agent You said: hello"]);
});

test("asks the user before the agent uses a tool", async () => {
  const { chat } = host(fakeAgent().link);
  await chat.start("claude");
  const sending = chat.send("draw a box");
  await settle();
  const [question] = chat.state().permissions;
  expect(question?.title).toBe("draw_rect");
  expect(question?.options.map((option) => option.id)).toEqual(["yes", "no"]);
  expect(chat.state().status).toBe("working");

  chat.answer(question?.id ?? "", "yes");
  await sending;
  expect(chat.state().permissions).toEqual([]);
  expect(texts(chat.state())).toEqual([
    "user draw a box",
    "tool draw_rect completed",
    "agent You said: draw a box",
  ]);
});

test("declining picks the agent's own reject option", async () => {
  const { chat } = host(fakeAgent().link);
  await chat.start("claude");
  const sending = chat.send("draw a box");
  await settle();
  chat.answer(chat.state().permissions[0]?.id ?? "", null);
  await sending;
  expect(texts(chat.state())).toContain("tool draw_rect failed");
});

test("an agent that needs a sign-in says how", async () => {
  const { chat } = host(fakeAgent({ authRequired: true }).link);
  await chat.start("codex");
  expect(chat.state().status).toBe("needs_login");
  expect(chat.state().error).toBe("Sign in first.");
});

test("an agent that cannot start reports why", async () => {
  const { chat } = host(new Error("Motif could not find the agy command."));
  await chat.start("antigravity");
  expect(chat.state()).toMatchObject({
    status: "failed",
    error: "Motif could not find the agy command.",
  });
});

test("an agent that exits on its own fails the chat with its last words", async () => {
  const fake = fakeAgent();
  const { chat } = host(fake.link);
  await chat.start("antigravity");
  fake.exit("boot\npanic: out of tokens\n");
  await settle();
  expect(chat.state().status).toBe("failed");
  expect(chat.state().error).toBe(
    "Antigravity stopped.\nboot\npanic: out of tokens",
  );
});

test("sending before the agent is ready is refused", async () => {
  const { chat } = host(fakeAgent().link);
  expect(chat.send("hi")).rejects.toThrow("Start a chat");
});

test("stopping ends the agent and keeps the transcript", async () => {
  let killed = false;
  const fake = fakeAgent();
  const { chat } = host({
    ...fake.link,
    kill: () => {
      killed = true;
    },
  });
  await chat.start("antigravity");
  await chat.send("hi");
  await chat.stop();
  expect(killed).toBe(true);
  expect(chat.state().status).toBe("idle");
  expect(chat.state().entries).toHaveLength(2);
});
