import { useEffect, useRef, useState } from "react";
import { AgentIcon } from "../activity/agent-icon";
import type { RemoteChange } from "../session/document-client";

/** A cursor fades once its agent has made no edit for this long, and is gone soon after. */
const IDLE_MS = 6000;
const GONE_MS = 8000;

/** Agents get these in the order they first edit: light enough for dark text in either theme. */
const COLORS = ["#c58bff", "#ff9f43", "#2ec4b6", "#ff6b9a"];

/** A pointer like a map's arrow, its tip at (3, 3); round joins soften the corners. */
const ARROW = "M3 3L21.5 9.5L13 12.5L9.5 21.5Z";

interface Mark extends RemoteChange {
  color: string;
  at: number;
}

/**
 * Where each agent is working: a named pointer that moves to its latest edit, and the
 * area that edit changed. Sits in the canvas frame, so positions are sprite pixels × scale.
 */
export function AgentCursors({
  change,
  scale,
}: {
  change: RemoteChange | null;
  scale: number;
}) {
  const [marks, setMarks] = useState<Mark[]>([]);
  const [now, setNow] = useState(() => Date.now());
  const colors = useRef(new Map<string, string>());

  useEffect(() => {
    if (!change) {
      return;
    }
    const known = colors.current;
    if (!known.has(change.actorName)) {
      known.set(change.actorName, COLORS[known.size % COLORS.length]);
    }
    const color = known.get(change.actorName) ?? COLORS[0];
    const at = Date.now();
    setNow(at);
    setMarks((current) => [
      ...current.filter((mark) => mark.actorName !== change.actorName),
      { ...change, color, at },
    ]);
  }, [change]);

  // A slow tick fades and then drops agents that have gone quiet.
  const active = marks.length > 0;
  useEffect(() => {
    if (!active) {
      return;
    }
    const timer = setInterval(() => {
      const time = Date.now();
      setNow(time);
      setMarks((current) => current.filter((mark) => time - mark.at < GONE_MS));
    }, 1000);
    return () => clearInterval(timer);
  }, [active]);

  return (
    <>
      {marks.map((mark) => {
        const { rect } = mark;
        const tipX = (rect.x + rect.width / 2) * scale;
        const tipY = (rect.y + rect.height / 2) * scale;
        const idle = now - mark.at >= IDLE_MS;
        return (
          <div
            key={mark.actorName}
            className={idle ? "agent-presence idle" : "agent-presence"}
            style={{ "--agent-color": mark.color } as React.CSSProperties}
          >
            <div
              key={mark.seq}
              className="agent-area"
              style={{
                left: rect.x * scale,
                top: rect.y * scale,
                width: rect.width * scale,
                height: rect.height * scale,
              }}
            />
            <div
              className="agent-cursor"
              style={{ transform: `translate(${tipX}px, ${tipY}px)` }}
            >
              <svg
                width={24}
                height={24}
                viewBox="0 0 24 24"
                className="agent-arrow"
                aria-hidden="true"
              >
                <path
                  d={ARROW}
                  fill="var(--ink)"
                  stroke="var(--ink)"
                  strokeWidth={4.5}
                  strokeLinejoin="round"
                />
                <path
                  d={ARROW}
                  fill="var(--agent-color)"
                  stroke="var(--agent-color)"
                  strokeWidth={2}
                  strokeLinejoin="round"
                />
              </svg>
              <div className="agent-tag">
                <span className="agent-name">
                  <AgentIcon name={mark.actorName} size={12} />
                  {mark.actorName}
                </span>
                <span className="agent-doing">{mark.label}</span>
              </div>
            </div>
          </div>
        );
      })}
    </>
  );
}
