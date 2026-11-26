import type { Sprite } from "@motif/core";
import type { DocumentClient } from "../session/document-client";

interface TimelineProps {
  client: DocumentClient;
  sprite: Sprite;
  activeFrame: string;
  /** The frame on screen, which differs from the active one during playback. */
  shownFrame: string;
  playing: boolean;
  onSelect(frameId: string): void;
  onTogglePlay(): void;
}

export function Timeline({
  client,
  sprite,
  activeFrame,
  shownFrame,
  playing,
  onSelect,
  onTogglePlay,
}: TimelineProps) {
  const activeIndex = sprite.frames.findIndex(
    (frame) => frame.id === activeFrame,
  );
  const tagsAt = (frameId: string): string[] =>
    sprite.tags
      .filter((tag) => tag.fromFrame === frameId)
      .map((tag) => tag.name);
  return (
    <section className="timeline" aria-label="Timeline">
      <button
        type="button"
        aria-pressed={playing}
        disabled={sprite.frames.length < 2}
        onClick={onTogglePlay}
      >
        {playing ? "Stop" : "Play"}
      </button>
      <ol className="frames">
        {sprite.frames.map((frame, index) => (
          <li key={frame.id}>
            <button
              type="button"
              className={frame.id === shownFrame ? "frame shown" : "frame"}
              aria-current={frame.id === activeFrame}
              title={`${frame.id} · ${frame.durationMs} ms`}
              onClick={() => onSelect(frame.id)}
            >
              <span className="frame-number">{index + 1}</span>
              <span className="id">{frame.id}</span>
              {tagsAt(frame.id).map((tag) => (
                <span key={tag} className="tag">
                  {tag}
                </span>
              ))}
            </button>
          </li>
        ))}
      </ol>
      <button
        type="button"
        title="Add an empty frame after this one"
        onClick={() =>
          client.submit("Add frame", [
            { type: "add_frame", index: activeIndex + 1 },
          ])
        }
      >
        New frame
      </button>
      <button
        type="button"
        title="Add a copy of this frame after it"
        onClick={() =>
          client.submit("Duplicate frame", [
            { type: "add_frame", index: activeIndex + 1, copyOf: activeFrame },
          ])
        }
      >
        Duplicate
      </button>
      <button
        type="button"
        disabled={sprite.frames.length === 1}
        onClick={() =>
          client.submit("Delete frame", [
            { type: "remove_frame", frame: activeFrame },
          ])
        }
      >
        Delete
      </button>
    </section>
  );
}
