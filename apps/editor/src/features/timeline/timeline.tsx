import { celKey, type Sprite } from "@motif/core";
import {
  ArrowDown,
  ArrowUp,
  Copy,
  Eye,
  EyeOff,
  Ghost,
  Pause,
  Play,
  Plus,
  SkipBack,
  SkipForward,
  StepBack,
  StepForward,
  Trash,
} from "lucide-react";
import { useState } from "react";
import type { DocumentClient } from "../session/document-client";
import { IconButton } from "../ui/icon-button";
import { CelThumbnail, isEmptyCel } from "./cel-thumbnail";

interface TimelineProps {
  client: DocumentClient;
  sprite: Sprite;
  revision: number;
  activeLayer: string;
  activeFrame: string;
  /** The frame on screen, which differs from the active one during playback. */
  shownFrame: string;
  playing: boolean;
  onion: boolean;
  /** How long a blank new frame lasts. */
  newFrameMs: number;
  onSelect(target: { layer?: string; frame?: string }): void;
  onTogglePlay(): void;
  onToggleOnion(): void;
}

/** Commits a number field on Enter or when it loses focus, like a desktop app would. */
function DurationField({
  value,
  onCommit,
}: {
  value: number;
  onCommit(value: number): void;
}) {
  return (
    <input
      key={value}
      className="duration"
      type="number"
      min={10}
      max={10000}
      step={10}
      defaultValue={value}
      aria-label="Frame duration in milliseconds"
      title="How long this frame shows, in milliseconds"
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.currentTarget.blur();
        }
      }}
      onBlur={(event) => {
        const next = Math.round(Number(event.currentTarget.value));
        if (Number.isFinite(next) && next >= 10 && next !== value) {
          onCommit(next);
        } else {
          event.currentTarget.value = String(value);
        }
      }}
    />
  );
}

/** The layer's name: click selects the layer, double-click renames it in place. */
function LayerName({
  name,
  id,
  active,
  onSelect,
  onRename,
}: {
  name: string;
  id: string;
  active: boolean;
  onSelect(): void;
  onRename(name: string): void;
}) {
  const [editing, setEditing] = useState(false);
  if (!editing) {
    return (
      <button
        type="button"
        className="layer-select"
        aria-current={active}
        title="Double-click to rename"
        onClick={onSelect}
        onDoubleClick={() => setEditing(true)}
      >
        <span className="layer-name">{name}</span>
        <span className="id">{id}</span>
      </button>
    );
  }
  return (
    <input
      className="layer-name-input"
      defaultValue={name}
      maxLength={80}
      // biome-ignore lint/a11y/noAutofocus: the field appears because the user asked to rename.
      autoFocus
      onFocus={(event) => event.currentTarget.select()}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.currentTarget.blur();
        } else if (event.key === "Escape") {
          event.currentTarget.value = name;
          event.currentTarget.blur();
        }
      }}
      onBlur={(event) => {
        const next = event.currentTarget.value.trim();
        setEditing(false);
        if (next && next !== name) {
          onRename(next);
        }
      }}
    />
  );
}

/** Layers as rows and frames as columns, like Aseprite's timeline. */
export function Timeline({
  client,
  sprite,
  revision,
  activeLayer,
  activeFrame,
  shownFrame,
  playing,
  onion,
  newFrameMs,
  onSelect,
  onTogglePlay,
  onToggleOnion,
}: TimelineProps) {
  const { frames } = sprite;
  const activeIndex = frames.findIndex((frame) => frame.id === activeFrame);
  const layerIndex = sprite.layers.findIndex(
    (layer) => layer.id === activeLayer,
  );
  const layer = sprite.layers[layerIndex];
  const frame = frames[activeIndex];
  const layersTopFirst = [...sprite.layers].reverse();
  const goTo = (index: number): void => {
    const next = frames[Math.max(0, Math.min(frames.length - 1, index))];
    if (next) {
      onSelect({ frame: next.id });
    }
  };
  const hasTags = sprite.tags.length > 0;
  const firstCelRow = hasTags ? 3 : 2;

  return (
    <section className="timeline" aria-label="Timeline">
      <div className="timeline-bar">
        <div className="group">
          <IconButton
            icon={SkipBack}
            label="First frame"
            onClick={() => goTo(0)}
          />
          <IconButton
            icon={StepBack}
            label="Previous frame"
            shortcut=","
            onClick={() => goTo(activeIndex - 1)}
          />
          <IconButton
            icon={playing ? Pause : Play}
            label={playing ? "Pause" : "Play"}
            shortcut="Enter"
            pressed={playing}
            disabled={frames.length < 2}
            onClick={onTogglePlay}
          />
          <IconButton
            icon={StepForward}
            label="Next frame"
            shortcut="."
            onClick={() => goTo(activeIndex + 1)}
          />
          <IconButton
            icon={SkipForward}
            label="Last frame"
            onClick={() => goTo(frames.length - 1)}
          />
        </div>
        <span className="frame-counter">
          {activeIndex + 1} / {frames.length}
        </span>
        <div className="group">
          <IconButton
            icon={Plus}
            label="New frame"
            onClick={() =>
              client.submit("Add frame", [
                {
                  type: "add_frame",
                  index: activeIndex + 1,
                  durationMs: newFrameMs,
                },
              ])
            }
          />
          <IconButton
            icon={Copy}
            label="Duplicate frame"
            onClick={() =>
              client.submit("Duplicate frame", [
                {
                  type: "add_frame",
                  index: activeIndex + 1,
                  copyOf: activeFrame,
                },
              ])
            }
          />
          <IconButton
            icon={Trash}
            label="Delete frame"
            disabled={frames.length === 1}
            onClick={() =>
              client.submit("Delete frame", [
                { type: "remove_frame", frame: activeFrame },
              ])
            }
          />
        </div>
        {frame && (
          <span className="duration-label">
            <DurationField
              value={frame.durationMs}
              onCommit={(durationMs) =>
                client.submit(`Frame ${activeIndex + 1}: ${durationMs} ms`, [
                  { type: "update_frame", frame: frame.id, durationMs },
                ])
              }
            />
            ms
          </span>
        )}
        <IconButton
          icon={Ghost}
          label="Onion skin: show the previous frame faintly"
          pressed={onion}
          onClick={onToggleOnion}
        />
      </div>

      <div className="timeline-scroll">
        <div
          className="timeline-grid"
          style={{
            gridTemplateColumns: `var(--layer-column) repeat(${frames.length}, var(--cel-size))`,
          }}
        >
          <div
            className="layers-head"
            style={{ gridRow: hasTags ? "1 / 3" : "1" }}
          >
            <span>Layers</span>
            <span className="group">
              <IconButton
                className="compact"
                icon={Plus}
                label="New layer"
                onClick={() =>
                  client.submit("Add layer", [
                    { type: "add_layer", index: layerIndex + 1 },
                  ])
                }
              />
              <IconButton
                className="compact"
                icon={ArrowUp}
                label="Move layer up"
                disabled={layerIndex >= sprite.layers.length - 1}
                onClick={() =>
                  layer &&
                  client.submit(`Move ${layer.name} up`, [
                    {
                      type: "move_layer",
                      layer: layer.id,
                      index: layerIndex + 1,
                    },
                  ])
                }
              />
              <IconButton
                className="compact"
                icon={ArrowDown}
                label="Move layer down"
                disabled={layerIndex <= 0}
                onClick={() =>
                  layer &&
                  client.submit(`Move ${layer.name} down`, [
                    {
                      type: "move_layer",
                      layer: layer.id,
                      index: layerIndex - 1,
                    },
                  ])
                }
              />
              <IconButton
                className="compact"
                icon={Trash}
                label="Delete layer"
                disabled={sprite.layers.length === 1}
                onClick={() =>
                  layer &&
                  client.submit(`Delete ${layer.name}`, [
                    { type: "remove_layer", layer: layer.id },
                  ])
                }
              />
            </span>
          </div>

          {sprite.tags.map((tag) => {
            const from = frames.findIndex((each) => each.id === tag.fromFrame);
            const to = frames.findIndex((each) => each.id === tag.toFrame);
            if (from < 0 || to < from) {
              return null;
            }
            return (
              <div
                key={tag.name}
                className="tag"
                title={`Tag "${tag.name}": frames ${from + 1}–${to + 1}`}
                style={{ gridRow: 1, gridColumn: `${from + 2} / ${to + 3}` }}
              >
                {tag.name}
              </div>
            );
          })}

          {frames.map((each, index) => (
            <button
              key={each.id}
              type="button"
              className={[
                "frame-head",
                each.id === activeFrame && "active",
                each.id === shownFrame && "shown",
              ]
                .filter(Boolean)
                .join(" ")}
              style={{ gridRow: hasTags ? 2 : 1, gridColumn: index + 2 }}
              title={`Frame ${index + 1} (${each.id}) · ${each.durationMs} ms`}
              onClick={() => onSelect({ frame: each.id })}
            >
              {index + 1}
            </button>
          ))}

          {layersTopFirst.map((row, rowIndex) => {
            const gridRow = firstCelRow + rowIndex;
            const isActive = row.id === activeLayer;
            return [
              <div
                key={row.id}
                className={isActive ? "layer-row active" : "layer-row"}
                style={{ gridRow }}
              >
                <button
                  type="button"
                  className={row.visible ? "eye" : "eye hidden"}
                  aria-pressed={row.visible}
                  aria-label={
                    row.visible ? `Hide ${row.name}` : `Show ${row.name}`
                  }
                  title={row.visible ? "Hide layer" : "Show layer"}
                  onClick={() =>
                    client.submit(
                      row.visible ? `Hide ${row.name}` : `Show ${row.name}`,
                      [
                        {
                          type: "update_layer",
                          layer: row.id,
                          visible: !row.visible,
                        },
                      ],
                    )
                  }
                >
                  {row.visible ? <Eye size={14} /> : <EyeOff size={14} />}
                </button>
                <LayerName
                  name={row.name}
                  id={row.id}
                  active={isActive}
                  onSelect={() => onSelect({ layer: row.id })}
                  onRename={(name) =>
                    client.submit(`Rename ${row.name} to ${name}`, [
                      { type: "update_layer", layer: row.id, name },
                    ])
                  }
                />
              </div>,
              ...frames.map((each, index) => {
                const pixels = sprite.cels.get(
                  celKey({ layer: row.id, frame: each.id }),
                )?.pixels;
                const classes = [
                  "cel",
                  isActive && each.id === activeFrame && "active",
                  (isActive || each.id === activeFrame) && "cross",
                  isEmptyCel(pixels) && "empty",
                  !row.visible && "hidden",
                ];
                return (
                  <button
                    key={`${row.id}:${each.id}`}
                    type="button"
                    className={classes.filter(Boolean).join(" ")}
                    style={{ gridRow, gridColumn: index + 2 }}
                    aria-label={`${row.name}, frame ${index + 1}`}
                    onClick={() => onSelect({ layer: row.id, frame: each.id })}
                  >
                    <CelThumbnail
                      sprite={sprite}
                      revision={revision}
                      pixels={pixels}
                    />
                  </button>
                );
              }),
            ];
          })}
        </div>
      </div>
    </section>
  );
}
