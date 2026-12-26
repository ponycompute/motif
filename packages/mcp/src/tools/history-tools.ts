import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { summarizeTransaction } from "@motif/session";
import { z } from "zod";
import type { MotifMcpOptions } from "../server";
import { describeRect, describeRevert, respond, text } from "./shared";

export function registerHistoryTools(
  server: McpServer,
  options: MotifMcpOptions,
): void {
  const { session, actor } = options;

  server.registerTool(
    "get_history",
    {
      title: "Get history",
      description:
        "Lists recent transactions, oldest first: who made each one (you, another agent or the user), what it changed and whether it has been reverted.",
      inputSchema: {
        limit: z
          .number()
          .int()
          .min(1)
          .max(200)
          .optional()
          .describe("Defaults to 20."),
      },
      annotations: { readOnlyHint: true },
    },
    ({ limit }) =>
      respond(() => {
        const history = session.getHistory();
        if (history.length === 0) {
          return text("No transactions yet.");
        }
        const me = actor().id;
        const lines = history.slice(-(limit ?? 20)).map((transaction) => {
          const summary = summarizeTransaction(
            transaction,
            session.isReverted(transaction.id),
          );
          const who =
            transaction.actor.id === me
              ? "you"
              : `${transaction.actor.kind} "${transaction.actor.name}"`;
          const where = summary.bounds
            ? `, ${describeRect(summary.bounds)}`
            : "";
          const task = summary.task ? ` [task "${summary.task.label}"]` : "";
          const status = summary.reverted ? " [reverted]" : "";
          return `${transaction.id} ${transaction.kind} by ${who}: ${transaction.label} (${summary.changedPixels} px${where})${task}${status}`;
        });
        return text(lines.join("\n"));
      }),
  );

  server.registerTool(
    "undo",
    {
      title: "Undo",
      description:
        "Reverts an edit. With no transactionId, reverts your own latest edit that is still in effect. With wholeTask, reverts every edit made for the same request in one step: use it when the user wants the whole request undone. Pixels someone drew over afterwards are left as they are.",
      inputSchema: {
        transactionId: z
          .string()
          .optional()
          .describe(
            'A specific edit from get_history, such as "T12". It may be anyone\'s edit.',
          ),
        wholeTask: z
          .boolean()
          .optional()
          .describe(
            "Revert the edit's whole task: every edit given the same task text.",
          ),
      },
    },
    ({ transactionId, wholeTask }) =>
      respond(() => {
        if (transactionId) {
          return text(
            describeRevert(
              session.revert(actor(), transactionId, { wholeTask }),
            ),
          );
        }
        const outcome = session.undo(actor(), { wholeTask });
        return text(
          outcome ? describeRevert(outcome) : "You have no edits left to undo.",
        );
      }),
  );
}
