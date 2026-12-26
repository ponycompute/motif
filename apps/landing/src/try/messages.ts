/** Messages between the landing page and the editor demo in its iframe. Same origin only. */

export type DemoCommand = "slime" | "eyes" | "ground" | "idle" | "reset";

export interface DemoStatus {
  busy: boolean;
  /** What the agent is doing or just did, in one line. */
  text: string;
}

/** One edit the agent made, under the name of the MCP tool a real agent would call. */
export interface DemoCall {
  tool: string;
  detail: string;
}

export type ToDemo = {
  source: "motif-landing";
  type: "command";
  command: DemoCommand;
};

export type FromDemo =
  | { source: "motif-demo"; type: "ready" }
  | { source: "motif-demo"; type: "call"; call: DemoCall }
  | { source: "motif-demo"; type: "status"; status: DemoStatus };

export const isFromDemo = (data: unknown): data is FromDemo =>
  typeof data === "object" &&
  data !== null &&
  (data as { source?: unknown }).source === "motif-demo";

export const isToDemo = (data: unknown): data is ToDemo =>
  typeof data === "object" &&
  data !== null &&
  (data as { source?: unknown }).source === "motif-landing";
