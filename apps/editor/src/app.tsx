import type { Rect } from "@motif/core";
import { useEffect, useState, useSyncExternalStore } from "react";
import { ActivityPanel } from "./features/activity/activity-panel";
import { CanvasView } from "./features/canvas/canvas-view";
import { LayersPanel } from "./features/layers/layers-panel";
import {
  OpenedNotice,
  OpenFileButton,
  useFileDrop,
} from "./features/open-file/open-file";
import { PalettePanel } from "./features/palette/palette-panel";
import type { DocumentClient } from "./features/session/document-client";
import { Timeline } from "./features/timeline/timeline";
import { usePlayback } from "./features/timeline/use-playback";

type Tool = "pencil" | "eraser" | "select";

const STATUS_TEXT = {
  connecting: "Connecting…",
  open: "Connected",
  closed: 'Disconnected. Retrying… Is "motif serve" still running?',
} as const;

export function App({ client }: { client: DocumentClient }) {
  const state = useSyncExternalStore(client.subscribe, client.getState);
  const [tool, setTool] = useState<Tool>("pencil");
  const [color, setColor] = useState(1);
  const [hover, setHover] = useState<{ x: number; y: number } | null>(null);
  const [selectedLayer, setSelectedLayer] = useState<string | null>(null);
  const [selectedFrame, setSelectedFrame] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [selection, setSelection] = useState<Rect | null>(null);
  const { sprite } = state;
  const hasWork = state.history.length > 0;
  const drop = useFileDrop(client, hasWork);

  // A selection can outlive what it points at: an agent may delete the layer or frame.
  const activeLayer =
    sprite?.layers.find((layer) => layer.id === selectedLayer)?.id ??
    sprite?.layers[sprite.layers.length - 1]?.id ??
    "";
  const activeFrame =
    sprite?.frames.find((frame) => frame.id === selectedFrame)?.id ??
    sprite?.frames[0]?.id ??
    "";
  const activeColor =
    sprite && color < sprite.palette.colors.length ? color : 1;
  const canPlay = (sprite?.frames.length ?? 0) > 1;
  const playingFrame = usePlayback(sprite, playing && canPlay, activeFrame);

  const selectionKey = selection
    ? `${selection.x},${selection.y},${selection.width},${selection.height}`
    : "";
  // biome-ignore lint/correctness/useExhaustiveDependencies: selectionKey stands for the selection's value.
  useEffect(() => {
    if (activeLayer && activeFrame) {
      client.setPresence({
        layer: activeLayer,
        frame: activeFrame,
        color: activeColor,
        selection,
      });
    }
  }, [client, activeLayer, activeFrame, activeColor, selectionKey]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      const key = event.key.toLowerCase();
      if ((event.metaKey || event.ctrlKey) && key === "z") {
        event.preventDefault();
        if (event.shiftKey) {
          client.redo();
        } else {
          client.undo();
        }
      } else if (
        !event.metaKey &&
        !event.ctrlKey &&
        !event.altKey &&
        !(event.target instanceof HTMLInputElement)
      ) {
        if (key === "b") setTool("pencil");
        if (key === "e") setTool("eraser");
        if (key === "m") setTool("select");
        if (key === "escape") setSelection(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [client]);

  return (
    <div className={drop.dragging ? "app dropping" : "app"} {...drop.handlers}>
      <header className="toolbar">
        <strong className="brand">Motif</strong>
        <div className="tools" role="toolbar" aria-label="Tools">
          <button
            type="button"
            aria-pressed={tool === "pencil"}
            onClick={() => setTool("pencil")}
            title="Pencil (B)"
          >
            Pencil
          </button>
          <button
            type="button"
            aria-pressed={tool === "eraser"}
            onClick={() => setTool("eraser")}
            title="Eraser (E)"
          >
            Eraser
          </button>
          <button
            type="button"
            aria-pressed={tool === "select"}
            onClick={() => setTool("select")}
            title="Select a region to point your agent at (M). Esc clears it."
          >
            Select
          </button>
          <span className="divider" />
          <button
            type="button"
            onClick={client.undo}
            title="Undo your last edit (⌘Z)"
          >
            Undo
          </button>
          <button type="button" onClick={client.redo} title="Redo (⇧⌘Z)">
            Redo
          </button>
          <span className="divider" />
          <OpenFileButton client={client} hasWork={hasWork} />
        </div>
        <span className="sprite-name">
          {sprite ? `${sprite.name} · ${sprite.width}×${sprite.height}` : ""}
        </span>
      </header>

      {sprite ? (
        <CanvasView
          client={client}
          state={state}
          sprite={sprite}
          target={{ layer: activeLayer, frame: activeFrame }}
          playingFrame={playingFrame}
          mode={tool === "select" ? "select" : "draw"}
          selection={selection}
          onSelectionChange={setSelection}
          color={tool === "eraser" ? 0 : activeColor}
          strokeLabel={tool === "eraser" ? "Eraser" : "Pencil"}
          onHover={setHover}
        />
      ) : (
        <div className="canvas-area empty">{STATUS_TEXT[state.status]}</div>
      )}

      <aside className="sidebar">
        {sprite && (
          <>
            <PalettePanel
              client={client}
              palette={sprite.palette}
              selected={activeColor}
              onSelect={(index) => {
                setColor(index);
                setTool("pencil");
              }}
            />
            <LayersPanel
              client={client}
              sprite={sprite}
              activeLayer={activeLayer}
              onSelect={setSelectedLayer}
            />
          </>
        )}
        <ActivityPanel history={state.history} onRevert={client.revert} />
      </aside>

      {sprite && (
        <Timeline
          client={client}
          sprite={sprite}
          activeFrame={activeFrame}
          shownFrame={playingFrame ?? activeFrame}
          playing={playing && canPlay}
          onSelect={(frameId) => {
            setPlaying(false);
            setSelectedFrame(frameId);
          }}
          onTogglePlay={() => setPlaying((value) => !value)}
        />
      )}

      <OpenedNotice client={client} />

      <footer className="statusbar">
        <span className={`connection ${state.status}`}>
          {STATUS_TEXT[state.status]}
        </span>
        {state.lastError && <span className="error">{state.lastError}</span>}
        <span className="coordinates">
          {hover ? `x ${hover.x}, y ${hover.y}` : ""}
        </span>
      </footer>
    </div>
  );
}
