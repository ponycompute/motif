import {
  type RefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { type DemoCommand, isFromDemo, type ToDemo } from "../try/messages";

export interface TranscriptLine {
  id: number;
  kind: "you" | "call" | "say";
  text: string;
  /** The MCP tool, on a call. */
  tool?: string;
}

export const DEMO_PROMPTS: { command: DemoCommand; prompt: string }[] = [
  { command: "slime", prompt: "draw a slime" },
  { command: "ground", prompt: "put it on a grass tilemap" },
  { command: "eyes", prompt: "make the eyes bigger" },
  { command: "idle", prompt: "animate a 4-frame idle" },
  { command: "reset", prompt: "start over" },
];

/** What the agent does by itself when the page opens. The rest is left for the visitor. */
const OPENING: DemoCommand[] = ["slime", "ground"];

/** Talks to the editor in the iframe: sends prompts, and collects what the agent answers. */
export function useDemo(frame: RefObject<HTMLIFrameElement | null>) {
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [lines, setLines] = useState<TranscriptLine[]>([]);
  const queue = useRef([...OPENING]);
  const nextId = useRef(0);

  const add = useCallback((line: Omit<TranscriptLine, "id">): void => {
    const id = nextId.current++;
    setLines((current) => [...current, { ...line, id }].slice(-40));
  }, []);

  const send = useCallback(
    (command: DemoCommand): void => {
      const target = frame.current?.contentWindow;
      const prompt = DEMO_PROMPTS.find((each) => each.command === command);
      if (!target || !prompt) {
        return;
      }
      if (command === "reset") {
        setLines([]);
      }
      add({ kind: "you", text: prompt.prompt });
      setBusy(true);
      const message: ToDemo = {
        source: "motif-landing",
        type: "command",
        command,
      };
      target.postMessage(message, window.location.origin);
    },
    [add, frame],
  );

  useEffect(() => {
    let last = "";
    const onMessage = ({ origin, source, data }: MessageEvent): void => {
      if (
        origin !== window.location.origin ||
        source !== frame.current?.contentWindow ||
        !isFromDemo(data)
      ) {
        return;
      }
      if (data.type === "ready") {
        // A newly loaded editor is blank, so its demo starts from the beginning.
        queue.current = [...OPENING];
        setLines([]);
        setBusy(false);
        setReady(true);
      } else if (data.type === "call") {
        add({ kind: "call", tool: data.call.tool, text: data.call.detail });
      } else {
        last = data.status.text;
        if (!data.status.busy) {
          setBusy(false);
          add({ kind: "say", text: last });
        }
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [add, frame]);

  useEffect(() => {
    if (!ready || busy || queue.current.length === 0) {
      return;
    }
    const timer = setTimeout(() => {
      const command = queue.current.shift();
      if (command) {
        send(command);
      }
    }, 700);
    return () => clearTimeout(timer);
  }, [ready, busy, send]);

  const ask = (command: DemoCommand): void => {
    queue.current = [];
    send(command);
  };
  return { ready, busy, lines, ask };
}
