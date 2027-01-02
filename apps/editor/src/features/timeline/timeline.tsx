import {
  celKey,
  isLayerShown,
  layerBlock,
  layerDepth,
  layerStep,
  MAX_LAYERS,
  type MergeOp,
  mergeDownProblem,
  mergeLayerOps,
  pixelVersion,
  type Sprite,
  type Tag as SpriteTag,
} from "@motif/core";
import { memo, useRef, useState } from "react";
import type { DocumentClient } from "../session/document-client";
import { TilemapLayerDialog } from "../tilemap/tilemap-layer-dialog";
import { IconButton } from "../ui/icon-button";
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  Copy,
  Eye,
  EyeOff,
  Flatten,
  Folder,
  FolderPlus,
  Ghost,
  Grid2x2Plus,
  ImagePlus,
  Link,
  Link2,
  Pause,
  Play,
  Plus,
  Repeat,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  StepBack,
  StepForward,
  Tag,
  Trash,
  Unlink,
  X,
} from "../ui/pixel-icons";
import { scrollSideways } from "../ui/wheel-scroll";
import { isEmptyCel } from "./cel-pixels";
import { CelThumbnail } from "./cel-thumbnail";
import { editedFrames, framesLabel } from "./edit-targets";
import {
  type CelRange,
  inRange,
  normalizeRange,
  reorderFrameOps,
} from "./frame-ops";
import { BLEND_MODE_LABELS, LayerDialog } from "./layer-dialog";
import { referenceImageOps } from "./reference-image";
import { TagDialog } from "./tag-dialog";
import { PLAYBACK_SPEEDS } from "./use-playback";

const DIRECTION_MARKS = { forward: "→", reverse: "←", pingpong: "⇄" } as const;

interface TimelineProps {
  client: DocumentClient;
  sprite: Sprite;
  /** Bumped when the sprite changes in place, so that the timeline renders again. */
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
  /** The tag playback loops, if any. */
  loopTag: string | null;
  onLoopTagChange(name: string | null): void;
  speed: number;
  onSpeedChange(speed: number): void;
  /** Cels picked with Shift-click: edits go to all their frames, and Copy takes them all. */
  range: CelRange | null;
  onRangeChange(range: CelRange | null): void;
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

/**
 * Layers as rows and frames as columns, like Aseprite's timeline. Memoized, because the app
 * renders on every pointer move: pass callbacks that stay the same between renders.
 */
export const Timeline = memo(function Timeline({
  client,
  sprite,
  activeLayer,
  activeFrame,
  shownFrame,
  playing,
  onion,
  newFrameMs,
  onSelect,
  onTogglePlay,
  onToggleOnion,
  loopTag,
  onLoopTagChange,
  speed,
  onSpeedChange,
  range,
  onRangeChange,
}: TimelineProps) {
  const [tagDialog, setTagDialog] = useState<{ tag: SpriteTag | null } | null>(
    null,
  );
  const [layerDialog, setLayerDialog] = useState<string | null>(null);
  const [tilemapDialog, setTilemapDialog] = useState(false);
  /** Groups folded shut in the timeline; only this view hides their rows. */
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  /** The frames being dragged to a new place in the timeline. */
  const draggingRef = useRef<string[] | null>(null);
  const referenceInput = useRef<HTMLInputElement>(null);
  const [dropBefore, setDropBefore] = useState<number | null>(null);
  const { frames } = sprite;
  const activeIndex = frames.findIndex((frame) => frame.id === activeFrame);
  const layerIndex = sprite.layers.findIndex(
    (layer) => layer.id === activeLayer,
  );
  const layer = sprite.layers[layerIndex];
  const frame = frames[activeIndex];
  const { layers } = sprite;
  // Rows top first, leaving out layers inside a folded group.
  const rows = layers
    .map((row, stackIndex) => ({ row, stackIndex }))
    .reverse()
    .filter(
      ({ stackIndex }) =>
        !layers.some(
          (group, groupIndex) =>
            collapsed.has(group.id) &&
            groupIndex !== stackIndex &&
            layerBlock(layers, groupIndex)[0] <= stackIndex &&
            stackIndex < groupIndex,
        ),
    );
  const imageLayers = layers.filter((each) => !each.group).length;
  const removesLast =
    !layer ||
    (() => {
      const [start, end] = layerBlock(layers, layerIndex);
      return (
        layers.slice(start, end + 1).filter((each) => !each.group).length >=
        imageLayers
      );
    })();
  const moveLayer = (direction: 1 | -1): void => {
    const step = layer && layerStep(layers, layer.id, direction);
    if (layer && step) {
      client.submit(`Move ${layer.name} ${direction > 0 ? "up" : "down"}`, [
        { type: "move_layer", layer: layer.id, ...step },
      ]);
    }
  };
  const layersToCopy = layer
    ? layerIndex - layerBlock(layers, layerIndex)[0] + 1
    : 0;
  const duplicateLayer = (): void => {
    if (!layer) {
      return;
    }
    client.submit(`Duplicate ${layer.name}`, [
      { type: "duplicate_layer", layer: layer.id },
    ]);
    // The copy takes the next id, so it can be edited right away.
    onRangeChange(null);
    onSelect({ layer: `L${sprite.nextLayerNumber}` });
  };
  const mergeProblem =
    layer && !layer.group ? mergeDownProblem(layers, layer.id) : null;
  const mergeLayer = (): void => {
    if (!layer) {
      return;
    }
    const op: MergeOp = {
      type: layer.group ? "merge_group" : "merge_down",
      layer: layer.id,
    };
    const into = layer.group ? layer : layers[layerIndex - 1];
    client.submit(
      layer.group
        ? `Merge ${layer.name} into one layer`
        : `Merge ${layer.name} into ${into.name}`,
      mergeLayerOps(sprite, op).ops,
    );
    onRangeChange(null);
    onSelect({ layer: into.id });
  };
  /** New layers go above the active one, in its group; on a group, inside it at the top. */
  const placeNew = () =>
    layer?.group
      ? { parent: layer.id }
      : {
          index: layerIndex + 1,
          ...(layer?.parent ? { parent: layer.parent } : {}),
        };
  const goTo = (index: number): void => {
    const next = frames[Math.max(0, Math.min(frames.length - 1, index))];
    if (next) {
      onSelect({ frame: next.id });
    }
  };
  const hasTags = sprite.tags.length > 0;
  const shownRange = range ? normalizeRange(range) : null;
  const edited =
    layer && !layer.group ? editedFrames(range, layerIndex, activeIndex) : null;
  const selectedFrames: [number, number] = shownRange
    ? shownRange.frames
    : [activeIndex, activeIndex];

  /** Shift-click: extends the range from the active cel; a plain click clears it. */
  const pick = (
    event: React.MouseEvent,
    target: { layer?: number; frame: number },
  ): void => {
    if (event.shiftKey) {
      onRangeChange({
        layers:
          target.layer === undefined
            ? [0, sprite.layers.length - 1]
            : [layerIndex, target.layer],
        frames: [activeIndex, target.frame],
      });
      return;
    }
    onRangeChange(null);
    onSelect({
      layer:
        target.layer === undefined ? undefined : sprite.layers[target.layer].id,
      frame: frames[target.frame].id,
    });
  };

  /** Layer and frame positions of the selected cels, or of the active cel. */
  const selectedCels = (): { layer: number; frame: number }[] => {
    const block = shownRange ?? {
      layers: [layerIndex, layerIndex],
      frames: [activeIndex, activeIndex],
    };
    const cels: { layer: number; frame: number }[] = [];
    for (let layerAt = block.layers[0]; layerAt <= block.layers[1]; layerAt++) {
      for (
        let frameAt = block.frames[0];
        frameAt <= block.frames[1];
        frameAt++
      ) {
        cels.push({ layer: layerAt, frame: frameAt });
      }
    }
    return cels;
  };
  const celAt = (layerAt: number, frameAt: number) =>
    sprite.cels.get(
      celKey({ layer: sprite.layers[layerAt].id, frame: frames[frameAt].id }),
    );
  // A cel object stored under more than one key is linked.
  const celUses = new Map<unknown, number>();
  for (const cel of sprite.cels.values()) {
    celUses.set(cel, (celUses.get(cel) ?? 0) + 1);
  }
  const isLinked = (layerAt: number, frameAt: number): boolean => {
    const cel = celAt(layerAt, frameAt);
    return cel !== undefined && (celUses.get(cel) ?? 0) > 1;
  };
  const canLink =
    shownRange !== null && shownRange.frames[0] < shownRange.frames[1];
  const linkRange = (): void => {
    if (!shownRange) {
      return;
    }
    const linkedFrames = frames
      .slice(shownRange.frames[0], shownRange.frames[1] + 1)
      .map((frame) => frame.id);
    const ops = [];
    for (
      let layerAt = shownRange.layers[0];
      layerAt <= shownRange.layers[1];
      layerAt++
    ) {
      if (sprite.layers[layerAt].group) {
        continue;
      }
      ops.push({
        type: "link_cels" as const,
        layer: sprite.layers[layerAt].id,
        frames: linkedFrames,
      });
    }
    client.submit(`Link ${linkedFrames.length} frames`, ops);
  };
  const unlinkTargets = selectedCels().filter(
    ({ layer: layerAt, frame: frameAt }) => isLinked(layerAt, frameAt),
  );
  const unlinkCels = (): void => {
    client.submit(
      unlinkTargets.length === 1
        ? "Unlink cel"
        : `Unlink ${unlinkTargets.length} cels`,
      unlinkTargets.map(({ layer: layerAt, frame: frameAt }) => ({
        type: "unlink_cel" as const,
        layer: sprite.layers[layerAt].id,
        frame: frames[frameAt].id,
      })),
    );
  };

  const dropPosition = (event: React.DragEvent, index: number): number => {
    const bounds = event.currentTarget.getBoundingClientRect();
    return event.clientX > bounds.left + bounds.width / 2 ? index + 1 : index;
  };
  const dropFrames = (insertBefore: number): void => {
    const moving = draggingRef.current;
    draggingRef.current = null;
    setDropBefore(null);
    if (!moving) {
      return;
    }
    const ops = reorderFrameOps(
      frames.map((each) => each.id),
      moving,
      insertBefore,
    );
    if (ops.length > 0) {
      onRangeChange(null);
      client.submit(
        moving.length === 1
          ? `Move frame ${frames.findIndex((each) => each.id === moving[0]) + 1}`
          : `Move ${moving.length} frames`,
        ops,
      );
    }
  };
  const firstCelRow = hasTags ? 3 : 2;

  return (
    <section className="timeline" aria-label="Timeline">
      <div className="timeline-bar" onWheel={scrollSideways}>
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
        {edited && (
          <button
            type="button"
            className="editing-frames"
            title={`Drawing and other edits change "${layer?.name}" on ${framesLabel(edited)}.\nClick, or press Esc, to edit one frame again.`}
            onClick={() => onRangeChange(null)}
          >
            Editing {framesLabel(edited)}
            <X size={12} aria-hidden />
          </button>
        )}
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
            icon={Link2}
            label="Duplicate frame with linked cels (they keep showing the same pixels)"
            onClick={() =>
              client.submit("Duplicate frame, linked", [
                {
                  type: "add_frame",
                  index: activeIndex + 1,
                  copyOf: activeFrame,
                  linked: true,
                },
              ])
            }
          />
          <IconButton
            icon={Link}
            label="Link the selected cels: each layer shows its first frame's pixels on every selected frame"
            disabled={!canLink}
            onClick={linkRange}
          />
          <IconButton
            icon={Unlink}
            label="Unlink: give the selected cels their own pixels"
            disabled={unlinkTargets.length === 0}
            onClick={unlinkCels}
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
        <span className="divider" />
        <select
          className="speed"
          aria-label="Playback speed"
          title="Playback speed"
          value={speed}
          onChange={(event) => onSpeedChange(Number(event.target.value))}
        >
          {PLAYBACK_SPEEDS.map((each) => (
            <option key={each} value={each}>
              {each}×
            </option>
          ))}
        </select>
        <select
          className="loop-tag"
          aria-label="Loop"
          title="Play the whole timeline, or loop one tag in its direction"
          value={loopTag ?? ""}
          onChange={(event) => onLoopTagChange(event.target.value || null)}
        >
          <option value="">All frames</option>
          {sprite.tags.map((tag) => (
            <option key={tag.name} value={tag.name}>
              Loop {tag.name} {DIRECTION_MARKS[tag.direction ?? "forward"]}
            </option>
          ))}
        </select>
        <IconButton
          icon={Tag}
          label={
            selectedFrames[0] === selectedFrames[1]
              ? "New tag on this frame"
              : `New tag on frames ${selectedFrames[0] + 1}–${selectedFrames[1] + 1}`
          }
          onClick={() => setTagDialog({ tag: null })}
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
            <span className="visually-hidden">Layers</span>
            <span className="group">
              <IconButton
                className="compact"
                icon={Plus}
                label="New layer"
                onClick={() =>
                  client.submit("Add layer", [
                    { type: "add_layer", ...placeNew() },
                  ])
                }
              />
              <IconButton
                className="compact"
                icon={FolderPlus}
                label="New group"
                onClick={() =>
                  client.submit("Add group", [
                    {
                      type: "add_layer",
                      group: true,
                      index: layerIndex + 1,
                      ...(layer?.parent ? { parent: layer.parent } : {}),
                    },
                  ])
                }
              />
              <IconButton
                className="compact"
                icon={Grid2x2Plus}
                label="New tilemap layer: a grid of reusable tiles"
                onClick={() => setTilemapDialog(true)}
              />
              <IconButton
                className="compact"
                icon={ImagePlus}
                label="Add a reference image: shown for tracing, left out of exports"
                onClick={() => referenceInput.current?.click()}
              />
              <input
                ref={referenceInput}
                type="file"
                accept="image/*"
                className="visually-hidden"
                tabIndex={-1}
                aria-label="Reference image file"
                onChange={(event) => {
                  const file = event.currentTarget.files?.[0];
                  event.currentTarget.value = "";
                  if (!file) {
                    return;
                  }
                  void referenceImageOps(sprite, file).then(
                    (ops) => client.submit(`Add reference ${file.name}`, ops),
                    (error: unknown) =>
                      console.warn("Could not read the reference image", error),
                  );
                }}
              />
              <IconButton
                className="compact"
                icon={Copy}
                label={
                  layer?.group
                    ? "Duplicate group and its layers"
                    : "Duplicate layer"
                }
                disabled={!layer || layers.length + layersToCopy > MAX_LAYERS}
                onClick={duplicateLayer}
              />
              <IconButton
                className="compact"
                icon={Flatten}
                label={
                  layer?.group
                    ? "Merge group into one layer, without its hidden and reference layers"
                    : `Merge into the layer below${mergeProblem ? `. ${mergeProblem}` : ""}`
                }
                disabled={!layer || mergeProblem !== null}
                onClick={mergeLayer}
              />
              <IconButton
                className="compact"
                icon={ArrowUp}
                label="Move layer up"
                disabled={!layer || !layerStep(layers, layer.id, 1)}
                onClick={() => moveLayer(1)}
              />
              <IconButton
                className="compact"
                icon={ArrowDown}
                label="Move layer down"
                disabled={!layer || !layerStep(layers, layer.id, -1)}
                onClick={() => moveLayer(-1)}
              />
              <IconButton
                className="compact"
                icon={SlidersHorizontal}
                label="Layer properties: name, opacity and blend mode"
                disabled={!layer}
                onClick={() => layer && setLayerDialog(layer.id)}
              />
              <IconButton
                className="compact"
                icon={Trash}
                label={
                  layer?.group ? "Delete group and its layers" : "Delete layer"
                }
                disabled={removesLast}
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
              <button
                type="button"
                key={tag.name}
                className={tag.name === loopTag ? "tag looping" : "tag"}
                title={`Tag "${tag.name}": frames ${from + 1}–${to + 1}, plays ${tag.direction ?? "forward"}.\nClick to loop it, double-click to edit.`}
                style={{ gridRow: 1, gridColumn: `${from + 2} / ${to + 3}` }}
                onClick={() =>
                  onLoopTagChange(tag.name === loopTag ? null : tag.name)
                }
                onDoubleClick={() => setTagDialog({ tag })}
              >
                {tag.name === loopTag && <Repeat size={10} aria-hidden />}
                {tag.name}
                <span className="tag-direction" aria-hidden>
                  {DIRECTION_MARKS[tag.direction ?? "forward"]}
                </span>
              </button>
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
                shownRange &&
                  index >= shownRange.frames[0] &&
                  index <= shownRange.frames[1] &&
                  "in-range",
                dropBefore === index && "drop-before",
                dropBefore === index + 1 &&
                  index === frames.length - 1 &&
                  "drop-after",
              ]
                .filter(Boolean)
                .join(" ")}
              style={{ gridRow: hasTags ? 2 : 1, gridColumn: index + 2 }}
              title={`Frame ${index + 1} (${each.id}) · ${each.durationMs} ms\nDrag to move. Shift-click to select a run of frames and edit them together.`}
              draggable
              onDragStart={(event) => {
                const inSelection =
                  shownRange &&
                  index >= shownRange.frames[0] &&
                  index <= shownRange.frames[1];
                draggingRef.current = inSelection
                  ? frames
                      .slice(shownRange.frames[0], shownRange.frames[1] + 1)
                      .map((frame) => frame.id)
                  : [each.id];
                event.dataTransfer.effectAllowed = "move";
                event.dataTransfer.setData("text/plain", each.id);
              }}
              onDragOver={(event) => {
                if (!draggingRef.current) {
                  return;
                }
                event.preventDefault();
                setDropBefore(dropPosition(event, index));
              }}
              onDrop={(event) => {
                event.preventDefault();
                dropFrames(dropPosition(event, index));
              }}
              onDragEnd={() => {
                draggingRef.current = null;
                setDropBefore(null);
              }}
              onClick={(event) => pick(event, { frame: index })}
            >
              {index + 1}
            </button>
          ))}

          {rows.map(({ row, stackIndex }, rowIndex) => {
            const gridRow = firstCelRow + rowIndex;
            const isActive = row.id === activeLayer;
            const shown = isLayerShown(layers, stackIndex);
            const folded = collapsed.has(row.id);
            const blendLabel =
              row.blendMode && row.blendMode !== "normal"
                ? BLEND_MODE_LABELS[row.blendMode]
                : null;
            const details = [
              row.reference ? "Reference" : null,
              row.tileset ? "Tilemap" : null,
              blendLabel,
              row.opacity < 1 ? `${Math.round(row.opacity * 100)}%` : null,
            ].filter(Boolean);
            return [
              <div
                key={row.id}
                className={[
                  "layer-row",
                  isActive && "active",
                  row.group && "group-row",
                  row.reference && "reference-row",
                  !shown && "dimmed",
                ]
                  .filter(Boolean)
                  .join(" ")}
                style={
                  {
                    gridRow,
                    "--depth": layerDepth(layers, stackIndex),
                  } as React.CSSProperties
                }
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
                  {row.visible ? <Eye size={24} /> : <EyeOff size={24} />}
                </button>
                {row.group && (
                  <button
                    type="button"
                    className="fold"
                    aria-expanded={!folded}
                    aria-label={
                      folded ? `Open ${row.name}` : `Fold ${row.name}`
                    }
                    title={
                      folded
                        ? "Show the group's layers"
                        : "Hide the group's layers"
                    }
                    onClick={() =>
                      setCollapsed((current) => {
                        const next = new Set(current);
                        if (!next.delete(row.id)) {
                          next.add(row.id);
                        }
                        return next;
                      })
                    }
                  >
                    {folded ? (
                      <ChevronRight size={14} />
                    ) : (
                      <ChevronDown size={14} />
                    )}
                    <Folder size={13} />
                  </button>
                )}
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
                {details.length > 0 && (
                  <button
                    type="button"
                    className="layer-details"
                    title="Layer properties"
                    onClick={() => setLayerDialog(row.id)}
                  >
                    {details.join(" · ")}
                  </button>
                )}
              </div>,
              ...frames.map((each, index) => {
                if (row.group) {
                  return (
                    <div
                      key={`${row.id}:${each.id}`}
                      className="cel group-cel"
                      style={{ gridRow, gridColumn: index + 2 }}
                    />
                  );
                }
                const pixels = sprite.cels.get(
                  celKey({ layer: row.id, frame: each.id }),
                )?.pixels;
                const classes = [
                  "cel",
                  isActive && each.id === activeFrame && "active",
                  (isActive || each.id === activeFrame) && "cross",
                  isEmptyCel(pixels) && "empty",
                  !shown && "hidden",
                  inRange(range, stackIndex, index) && "in-range",
                  isActive &&
                    edited &&
                    index >= edited[0] &&
                    index <= edited[1] &&
                    "edited",
                  isLinked(stackIndex, index) && "linked",
                  index > 0 &&
                    pixels !== undefined &&
                    celAt(stackIndex, index - 1)?.pixels === pixels &&
                    "linked-left",
                ];
                return (
                  <button
                    key={`${row.id}:${each.id}`}
                    type="button"
                    className={classes.filter(Boolean).join(" ")}
                    style={{ gridRow, gridColumn: index + 2 }}
                    aria-label={`${row.name}, frame ${index + 1}${isLinked(stackIndex, index) ? ", linked" : ""}`}
                    title={
                      isLinked(stackIndex, index)
                        ? "Linked cel: drawing here changes every cel it is linked to"
                        : undefined
                    }
                    onClick={(event) =>
                      pick(event, { layer: stackIndex, frame: index })
                    }
                  >
                    <CelThumbnail
                      colors={sprite.palette.colors}
                      pixels={pixels}
                      version={pixels ? pixelVersion(pixels) : 0}
                      width={sprite.width}
                      height={sprite.height}
                    />
                  </button>
                );
              }),
            ];
          })}
        </div>
      </div>
      {tilemapDialog && (
        <TilemapLayerDialog
          sprite={sprite}
          placement={placeNew()}
          onClose={() => setTilemapDialog(false)}
          onCreate={(ops) => client.submit("Add tilemap layer", ops)}
        />
      )}
      {layerDialog &&
        (() => {
          const edited = layers.find((each) => each.id === layerDialog);
          return (
            edited && (
              <LayerDialog
                layer={edited}
                onClose={() => setLayerDialog(null)}
                onSave={(change) =>
                  client.submit(`Change ${edited.name}`, [
                    {
                      type: "update_layer",
                      layer: edited.id,
                      name: change.name,
                      opacity: change.opacity,
                      blendMode: change.blendMode,
                      ...(edited.group ? {} : { reference: change.reference }),
                    },
                  ])
                }
              />
            )
          );
        })()}
      {tagDialog && (
        <TagDialog
          sprite={sprite}
          tag={tagDialog.tag}
          defaultRange={selectedFrames}
          onSave={({ previousName, tag }) => {
            const renamed = previousName !== null && previousName !== tag.name;
            client.submit(
              previousName === null
                ? `Add tag ${tag.name}`
                : `Edit tag ${tag.name}`,
              [
                {
                  type: "set_tag",
                  name: previousName ?? tag.name,
                  ...(renamed ? { rename: tag.name } : {}),
                  fromFrame: tag.fromFrame,
                  toFrame: tag.toFrame,
                  direction: tag.direction,
                },
              ],
            );
            if (renamed && loopTag === previousName) {
              onLoopTagChange(tag.name);
            }
          }}
          onRemove={(name) => {
            client.submit(`Delete tag ${name}`, [{ type: "remove_tag", name }]);
            if (loopTag === name) {
              onLoopTagChange(null);
            }
          }}
          onClose={() => setTagDialog(null)}
        />
      )}
    </section>
  );
});
