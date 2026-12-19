import type { Sprite, Tag, TagDirection } from "@motif/core";
import { useState } from "react";
import { Segmented } from "../settings/controls";
import { Dialog, SizeField } from "../ui/dialog";

const DIRECTIONS: { value: TagDirection; label: string }[] = [
  { value: "forward", label: "Forward" },
  { value: "reverse", label: "Reverse" },
  { value: "pingpong", label: "Ping-pong" },
];

export interface TagChange {
  /** The tag's name before the change; null for a new tag. */
  previousName: string | null;
  tag: Tag;
}

/** Names a run of frames and sets how it plays, or removes a tag. */
export function TagDialog({
  sprite,
  tag,
  defaultRange,
  onSave,
  onRemove,
  onClose,
}: {
  sprite: Sprite;
  /** The tag to edit; null to make a new one. */
  tag: Tag | null;
  /** Frame positions a new tag covers to begin with. */
  defaultRange: [number, number];
  onSave(change: TagChange): void;
  onRemove(name: string): void;
  onClose(): void;
}) {
  const { frames, tags } = sprite;
  const positionOf = (id: string) =>
    frames.findIndex((frame) => frame.id === id);
  const [name, setName] = useState(() => {
    if (tag) {
      return tag.name;
    }
    let number = tags.length + 1;
    while (tags.some((each) => each.name === `Tag ${number}`)) {
      number++;
    }
    return `Tag ${number}`;
  });
  const [from, setFrom] = useState(
    (tag ? positionOf(tag.fromFrame) : defaultRange[0]) + 1,
  );
  const [to, setTo] = useState(
    (tag ? positionOf(tag.toFrame) : defaultRange[1]) + 1,
  );
  const [direction, setDirection] = useState<TagDirection>(
    tag?.direction ?? "forward",
  );

  const trimmed = name.trim();
  const clash =
    trimmed !== tag?.name && tags.some((each) => each.name === trimmed);
  const rangeValid =
    Number.isInteger(from) &&
    Number.isInteger(to) &&
    from >= 1 &&
    to <= frames.length &&
    from <= to;
  const valid =
    trimmed.length > 0 && trimmed.length <= 80 && !clash && rangeValid;

  return (
    <Dialog title={tag ? `Tag "${tag.name}"` : "New tag"} onClose={onClose}>
      <form
        method="dialog"
        onSubmit={(event) => {
          if (!valid) {
            event.preventDefault();
            return;
          }
          onSave({
            previousName: tag?.name ?? null,
            tag: {
              name: trimmed,
              fromFrame: frames[from - 1].id,
              toFrame: frames[to - 1].id,
              direction,
            },
          });
        }}
      >
        <label className="field wide">
          <span>Name</span>
          <input
            value={name}
            maxLength={80}
            autoFocus
            onFocus={(event) => event.currentTarget.select()}
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        <div className="size-row">
          <SizeField
            label="From frame"
            value={from}
            max={frames.length}
            onChange={setFrom}
          />
          <SizeField
            label="To frame"
            value={to}
            max={frames.length}
            onChange={setTo}
          />
        </div>
        <div className="field wide">
          <span>Plays</span>
          <Segmented<TagDirection>
            label="Direction"
            value={direction}
            options={DIRECTIONS}
            onChange={setDirection}
          />
        </div>
        {clash && (
          <p className="warning">Another tag is already named "{trimmed}".</p>
        )}
        {!rangeValid && (
          <p className="warning">
            Frames go from 1 to {frames.length}, and From comes before To.
          </p>
        )}
        <div className="dialog-actions">
          {tag && (
            <button
              type="button"
              className="secondary danger"
              onClick={() => {
                onRemove(tag.name);
                onClose();
              }}
            >
              Delete tag
            </button>
          )}
          <span className="spacer" />
          <button type="button" className="secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={!valid}>
            {tag ? "Save" : "Add tag"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
