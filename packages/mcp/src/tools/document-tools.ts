import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { DocumentTabs } from "../server";
import { respond, text } from "./shared";

/** The tabs, one line each, with the one in front marked. */
export function describeTabs(documents: DocumentTabs): string {
  const active = documents.activeId();
  return documents
    .list()
    .map(
      (document) =>
        `${document.id}: ${document.name}, ${document.width}x${document.height}${document.id === active ? " (in front)" : ""}`,
    )
    .join("\n");
}

export function registerDocumentTools(
  server: McpServer,
  documents: DocumentTabs,
): void {
  server.registerTool(
    "list_documents",
    {
      title: "List documents",
      description:
        "Lists the documents open as tabs in the editor, and which one is in front. Every other tool works on the one in front.",
      inputSchema: {},
      annotations: { readOnlyHint: true },
    },
    () => respond(() => text(describeTabs(documents))),
  );

  server.registerTool(
    "switch_document",
    {
      title: "Switch document",
      description:
        "Brings another open document to the front, so the following tools work on it. The user's editor shows it too.",
      inputSchema: {
        document: z
          .string()
          .describe('A document id from list_documents, such as "D2".'),
      },
    },
    ({ document }) =>
      respond(() => {
        documents.switchTo(document);
        return text(`${document} is in front.\n${describeTabs(documents)}`);
      }),
  );
}
