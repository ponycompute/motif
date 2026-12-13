import type { Rect } from "@motif/core";
import {
  FilePlus,
  Grid3x3,
  Maximize,
  Redo2,
  Settings as SettingsIcon,
  Undo2,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ActivityPanel } from "./features/activity/activity-panel";
import { CanvasView, type HoverInfo } from "./features/canvas/canvas-view";
import { useViewport } from "./features/canvas/use-viewport";
import { CanvasSizeDialog } from "./features/document/canvas-size-dialog";
import { NewSpriteDialog } from "./features/document/new-sprite-dialog";
import {
  OpenedNotice,
  OpenFileButton,
  useFileDrop,
  useFileOpener,
} from "./features/open-file/open-file";
import { PalettePanel } from "./features/palette/palette-panel";
import { PreviewPanel } from "./features/preview/preview-panel";
import type { DocumentClient } from "./features/session/document-client";
import { SettingsDialog } from "./features/settings/settings-dialog";
import { MOD } from "./features/settings/shortcuts";
import { Timeline } from "./features/timeline/timeline";
import { usePlayback } from "./features/timeline/use-playback";
import { ToolRail } from "./features/tools/tool-rail";
import { type Tool, toolForKey } from "./features/tools/tools";
import { IconButton } from "./features/ui/icon-button";
import { folderName, useWindowTitleBar } from "./features/window/title-bar";

const STATUS_TEXT = {
  connecting: "Connecting…",
  open: "Connected",
  closed: 'Disconnected. Retrying… Is "motif serve" still running?',
} as const;

/** Keys typed into a field belong to the field, not to the editor's shortcuts. */
function isTyping(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLInputElement ||
    target instanceof HTMLSelectElement ||
    target instanceof HTMLTextAreaElement
  );
}

export function App({
  client,
  embedded = false,
}: {
  client: DocumentClient;
  /** Running inside another page, such as the website's live demo. */
  embedded?: boolean;
}) {
  const state = useSyncExternalStore(client.subscribe, client.getState);
  const [tool, setTool] = useState<Tool>("pencil");
  const [primaryChoice, setPrimary] = useState(1);
  const [secondaryChoice, setSecondary] = useState(0);
  const [hover, setHover] = useState<HoverInfo | null>(null);
  const [selectedLayer, setSelectedLayer] = useState<string | null>(null);
  const [selectedFrame, setSelectedFrame] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [selection, setSelection] = useState<Rect | null>(null);
  const [spaceHeld, setSpaceHeld] = useState(false);
  const [dialog, setDialog] = useState<"new" | "size" | "settings" | null>(
    null,
  );
  const { sprite, settings } = state;
  const hasWork = state.history.length > 0;
  const opener = useFileOpener(client, hasWork);
  const drop = useFileDrop(opener);
  const viewport = useViewport(sprite?.width ?? 0, sprite?.height ?? 0);
  const titleBar = useWindowTitleBar();
  const project = state.hello?.projectDirectory;

  // A selection can outlive what it points at: an agent may delete the layer or frame.
  const activeLayer =
    sprite?.layers.find((layer) => layer.id === selectedLayer)?.id ??
    sprite?.layers[sprite.layers.length - 1]?.id ??
    "";
  const activeFrame =
    sprite?.frames.find((frame) => frame.id === selectedFrame)?.id ??
    sprite?.frames[0]?.id ??
    "";
  const paletteSize = sprite?.palette.colors.length ?? 0;
  const primary = primaryChoice < paletteSize ? primaryChoice : 1;
  const secondary = secondaryChoice < paletteSize ? secondaryChoice : 0;
  const frameCount = sprite?.frames.length ?? 0;
  const canPlay = frameCount > 1;
  const playingFrame = usePlayback(sprite, playing && canPlay, activeFrame);
  const frameIndex =
    sprite?.frames.findIndex(
      (frame) => frame.id === (playingFrame ?? activeFrame),
    ) ?? 0;

  const selectionKey = selection
    ? `${selection.x},${selection.y},${selection.width},${selection.height}`
    : "";
  // biome-ignore lint/correctness/useExhaustiveDependencies: selectionKey stands for the selection's value.
  useEffect(() => {
    if (activeLayer && activeFrame) {
      client.setPresence({
        layer: activeLayer,
        frame: activeFrame,
        color: primary,
        selection,
      });
    }
  }, [client, activeLayer, activeFrame, primary, selectionKey]);

  // Shortcuts read the latest state through a ref, so the listener is attached once.
  const shortcutState = useRef({
    sprite,
    activeFrame,
    primary,
    secondary,
    viewport,
  });
  shortcutState.current = { sprite, activeFrame, primary, secondary, viewport };
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  // The desktop app's Settings… menu item asks for the dialog with this event.
  useEffect(() => {
    const open = (): void => setDialog("settings");
    window.addEventListener("motif:open-settings", open);
    return () => window.removeEventListener("motif:open-settings", open);
  }, []);
  useEffect(() => {
    const stepFrame = (offset: number): void => {
      const { sprite: current, activeFrame: frameId } = shortcutState.current;
      if (!current) {
        return;
      }
      const index = current.frames.findIndex((frame) => frame.id === frameId);
      const next =
        current.frames[
          (index + offset + current.frames.length) % current.frames.length
        ];
      if (next) {
        setPlaying(false);
        setSelectedFrame(next.id);
      }
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      const key = event.key.toLowerCase();
      const command = event.metaKey || event.ctrlKey;
      if (command && key === ",") {
        event.preventDefault();
        setDialog("settings");
        return;
      }
      if (isTyping(event.target) || document.querySelector("dialog[open]")) {
        return;
      }
      const { viewport: view } = shortcutState.current;
      if (command) {
        if (key === "z") {
          event.preventDefault();
          event.shiftKey ? client.redo() : client.undo();
        } else if (key === "y") {
          event.preventDefault();
          client.redo();
        } else if (key === "'") {
          event.preventDefault();
          client.updateSettings({
            editor: { showGrid: !settingsRef.current.editor.showGrid },
          });
        }
        return;
      }
      if (event.altKey) {
        return;
      }
      if (key === " ") {
        event.preventDefault();
        setSpaceHeld(true);
        return;
      }
      const toolKey = toolForKey(key);
      if (toolKey) {
        setTool(toolKey);
      } else if (key === "x") {
        const { primary: first, secondary: second } = shortcutState.current;
        setPrimary(second);
        setSecondary(first);
      } else if (key === "escape") {
        setSelection(null);
      } else if (key === "+" || key === "=") {
        view.zoom(1);
      } else if (key === "-") {
        view.zoom(-1);
      } else if (key === "0") {
        view.fit();
      } else if (key === ",") {
        stepFrame(-1);
      } else if (key === ".") {
        stepFrame(1);
      } else if (key === "enter") {
        setPlaying((value) => !value);
      }
    };
    const onKeyUp = (event: KeyboardEvent): void => {
      if (event.key === " ") {
        setSpaceHeld(false);
      }
    };
    const onBlur = (): void => setSpaceHeld(false);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
    };
  }, [client]);

  const pick = (index: number, toSecondary: boolean): void => {
    if (toSecondary) {
      setSecondary(index);
    } else {
      setPrimary(index);
      if (tool === "eraser" || tool === "eyedropper") {
        setTool("pencil");
      }
    }
  };

  const layerName = sprite?.layers.find(
    (layer) => layer.id === activeLayer,
  )?.name;
  const hoverColor =
    hover && sprite ? sprite.palette.colors[hover.color] : undefined;

  return (
    <div
      className={[
        "app",
        drop.dragging && "dropping",
        titleBar.draggable && "window-titlebar",
        titleBar.trafficLights && "traffic-lights",
      ]
        .filter(Boolean)
        .join(" ")}
      // A stable hook for automation, such as the desktop app's smoke test.
      data-connection={state.status}
      style={
        {
          "--checker-light": settings.editor.checkerLight,
          "--checker-dark": settings.editor.checkerDark,
        } as React.CSSProperties
      }
      {...drop.handlers}
    >
      <header className="topbar">
        <div className="brand">
          <span className="logo" aria-hidden />
          <strong>Motif</strong>
        </div>
        <div className="group">
          <button
            type="button"
            className="text-button"
            title="Start a new, empty sprite"
            onClick={() => setDialog("new")}
          >
            <FilePlus size={15} strokeWidth={1.75} aria-hidden />
            New…
          </button>
          <OpenFileButton opener={opener} />
          <span className="divider" />
          <IconButton
            icon={Undo2}
            label="Undo your last edit"
            shortcut={`${MOD}Z`}
            onClick={client.undo}
          />
          <IconButton
            icon={Redo2}
            label="Redo"
            shortcut="⇧⌘Z"
            onClick={client.redo}
          />
        </div>
        <div className="document-title">
          {sprite && (
            <>
              {project && (
                <>
                  <span className="project-name" title={project}>
                    {folderName(project)}
                  </span>
                  <span className="title-separator" aria-hidden>
                    /
                  </span>
                </>
              )}
              <span className="sprite-name">{sprite.name}</span>
              <button
                type="button"
                className="sprite-size"
                title="Change the canvas size"
                onClick={() => setDialog("size")}
              >
                {sprite.width}×{sprite.height}
              </button>
            </>
          )}
        </div>
        <div className="group">
          <IconButton
            icon={Grid3x3}
            label="Pixel grid"
            shortcut={`${MOD}'`}
            pressed={settings.editor.showGrid}
            onClick={() =>
              client.updateSettings({
                editor: { showGrid: !settings.editor.showGrid },
              })
            }
          />
          <span className="divider" />
          <IconButton
            icon={ZoomOut}
            label="Zoom out"
            shortcut="−"
            onClick={() => viewport.zoom(-1)}
          />
          <button
            type="button"
            className="zoom-level"
            title="Fit to window (0)"
            onClick={viewport.fit}
          >
            {viewport.view.scale * 100}%
          </button>
          <IconButton
            icon={ZoomIn}
            label="Zoom in"
            shortcut="+"
            onClick={() => viewport.zoom(1)}
          />
          <IconButton
            icon={Maximize}
            label="Fit to window"
            shortcut="0"
            onClick={viewport.fit}
          />
          <span className="divider" />
          <IconButton
            icon={SettingsIcon}
            label="Settings"
            shortcut={`${MOD},`}
            onClick={() => setDialog("settings")}
          />
        </div>
        <span
          className={`connection ${state.status}`}
          title={STATUS_TEXT[state.status]}
        >
          <span className="dot" aria-hidden />
          {state.status === "open"
            ? "Live"
            : state.status === "connecting"
              ? "Connecting"
              : "Offline"}
        </span>
      </header>

      <ToolRail
        tool={tool}
        onToolChange={setTool}
        palette={sprite?.palette ?? null}
        primary={primary}
        secondary={secondary}
        onSwap={() => {
          setPrimary(secondary);
          setSecondary(primary);
        }}
      />

      {sprite ? (
        <CanvasView
          client={client}
          state={state}
          sprite={sprite}
          target={{ layer: activeLayer, frame: activeFrame }}
          playingFrame={playingFrame}
          tool={tool}
          panning={spaceHeld}
          primary={primary}
          secondary={secondary}
          selection={selection}
          onSelectionChange={setSelection}
          onPick={pick}
          onHover={setHover}
          viewport={viewport}
          settings={settings}
          embedded={embedded}
        />
      ) : (
        <div className="canvas-area empty" ref={viewport.containerRef}>
          {STATUS_TEXT[state.status]}
        </div>
      )}

      <aside className="sidebar">
        {sprite && (
          <>
            <PreviewPanel sprite={sprite} revision={state.revision} />
            <PalettePanel
              client={client}
              palette={sprite.palette}
              primary={primary}
              secondary={secondary}
              onPick={pick}
            />
          </>
        )}
        <ActivityPanel history={state.history} onRevert={client.revert} />
      </aside>

      {sprite && (
        <Timeline
          client={client}
          sprite={sprite}
          revision={state.revision}
          activeLayer={activeLayer}
          activeFrame={activeFrame}
          shownFrame={playingFrame ?? activeFrame}
          playing={playing && canPlay}
          onion={settings.onion.enabled}
          newFrameMs={settings.defaults.frameMs}
          onSelect={({ layer, frame }) => {
            if (layer) {
              setSelectedLayer(layer);
            }
            if (frame) {
              setPlaying(false);
              setSelectedFrame(frame);
            }
          }}
          onTogglePlay={() => setPlaying((value) => !value)}
          onToggleOnion={() =>
            client.updateSettings({
              onion: { enabled: !settings.onion.enabled },
            })
          }
        />
      )}

      <OpenedNotice client={client} />
      {opener.dialog}

      {dialog === "new" && (
        <NewSpriteDialog
          hasWork={hasWork}
          defaults={settings.defaults}
          onCreate={(options) => {
            setSelection(null);
            client.newSprite({
              ...options,
              frameMs: settings.defaults.frameMs,
            });
          }}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === "size" && sprite && (
        <CanvasSizeDialog
          width={sprite.width}
          height={sprite.height}
          onResize={({ width, height, anchor }) => {
            setSelection(null);
            client.submit(`Resize canvas to ${width}×${height}`, [
              { type: "resize_canvas", width, height, anchor },
            ]);
          }}
          onClose={() => setDialog(null)}
        />
      )}

      {dialog === "settings" && sprite && (
        <SettingsDialog
          client={client}
          state={state}
          sprite={sprite}
          onClose={() => setDialog(null)}
          onChangeSize={() => setDialog("size")}
        />
      )}

      <footer className="statusbar">
        {state.status !== "open" && (
          <span className={`connection-text ${state.status}`}>
            {STATUS_TEXT[state.status]}
          </span>
        )}
        {state.lastError && <span className="error">{state.lastError}</span>}
        {sprite && (
          <>
            <span>{layerName}</span>
            <span>
              Frame {frameIndex + 1}/{frameCount}
            </span>
            {selection && (
              <span>
                Selection {selection.width}×{selection.height} at {selection.x},
                {selection.y}
              </span>
            )}
          </>
        )}
        <span className="coordinates">
          {hover && (
            <>
              <span>
                {hover.x}, {hover.y}
              </span>
              <span className="hover-color">
                <span
                  className={
                    hover.color === 0
                      ? "mini-swatch transparent"
                      : "mini-swatch"
                  }
                  style={
                    hover.color === 0 ? undefined : { background: hoverColor }
                  }
                />
                {hover.color === 0
                  ? "transparent"
                  : `${hover.color} · ${hoverColor}`}
              </span>
            </>
          )}
        </span>
      </footer>
    </div>
  );
}
