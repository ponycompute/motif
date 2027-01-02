import {
  blankPixels,
  type CelTarget,
  celKey,
  colorModeOps,
  colorsLostToIndexed,
  convertPixels,
  isDirectColor,
  MotifError,
  type PixelData,
  type PixelGrid,
  type Rect,
  rgbaToPixels,
  tilesetOfLayer,
} from "@motif/core";
import { encodeMask } from "@motif/session";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  CanvasView,
  type HoverInfo,
  type TileMode,
} from "./features/canvas/canvas-view";
import { useViewport } from "./features/canvas/use-viewport";
import { SidePanels } from "./features/chat/side-panels";
import { CanvasSizeDialog } from "./features/document/canvas-size-dialog";
import {
  COLOR_MODE_LABELS,
  ColorModeSelect,
} from "./features/document/color-mode-select";
import { DocumentTabs } from "./features/document/document-tabs";
import { NewSpriteDialog } from "./features/document/new-sprite-dialog";
import { AdjustDialog } from "./features/effects/adjust-dialog";
import { type EffectDraft, runEffect } from "./features/effects/effects";
import { OutlineDialog } from "./features/effects/outline-dialog";
import { ExportDialog } from "./features/export/export-dialog";
import {
  OpenedNotice,
  OpenFileButton,
  useFileDrop,
  useFileOpener,
} from "./features/open-file/open-file";
import { PalettePanel } from "./features/palette/palette-panel";
import {
  colorHex,
  colorLabel,
  swatchColor,
} from "./features/palette/sprite-colors";
import { PreviewPanel } from "./features/preview/preview-panel";
import {
  type PixelSource,
  pixelSource,
  pixelsForSprite,
} from "./features/selection/copied-pixels";
import {
  clearWrites,
  type EditedCel,
  type Floating,
  floatingSelection,
  floatingStrokes,
  floatingTargets,
  isGridEmpty,
  liftFloating,
  liftSelection,
  mapGrids,
  rotateScaleFloating,
  TRANSFORM_LABELS,
  type Transform,
  transformFloating,
} from "./features/selection/floating";
import { invertSelection, type Selection } from "./features/selection/mask";
import {
  gridToRgba,
  markClipboard,
  pastedImage,
  sameImage,
  writeGridToClipboard,
} from "./features/selection/system-clipboard";
import { TransformDialog } from "./features/selection/transform-dialog";
import {
  acrossCels,
  type DocumentClient,
} from "./features/session/document-client";
import { SettingsDialog } from "./features/settings/settings-dialog";
import { MOD, SHIFT_MOD } from "./features/settings/shortcuts";
import { SliceDialog } from "./features/slices/slice-dialog";
import { orientationFor } from "./features/tilemap/tile-orientation";
import { TilesPanel } from "./features/tilemap/tiles-panel";
import {
  editedCels,
  editedFrames,
  editTargets,
  framesLabel,
} from "./features/timeline/edit-targets";
import {
  type CelBlock,
  type CelRange,
  copyCels,
  pasteCelOps,
  rangeSize,
} from "./features/timeline/frame-ops";
import { decodeImageFile } from "./features/timeline/reference-image";
import { Timeline } from "./features/timeline/timeline";
import { usePlayback } from "./features/timeline/use-playback";
import {
  type BrushOptions,
  clampBrushSize,
  DEFAULT_BRUSH,
} from "./features/tools/brush";
import { ToolOptions } from "./features/tools/tool-options";
import { ToolRail } from "./features/tools/tool-rail";
import { isSelectTool, type Tool, toolForKey } from "./features/tools/tools";
import { IconButton } from "./features/ui/icon-button";
import {
  Download,
  FilePlus,
  Grid2x2,
  Grid3x3,
  Maximize,
  Redo2,
  Settings as SettingsIcon,
  Undo2,
  ZoomIn,
  ZoomOut,
} from "./features/ui/pixel-icons";
import { useDocumentTheme } from "./features/window/theme";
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
  const [selection, setSelectionRect] = useState<Rect | null>(null);
  /** Lasso and wand selections: which pixels of `selection` are in it. */
  const [selectionMask, setSelectionMask] = useState<Uint8Array | null>(null);
  const setSelection = (rect: Rect | null, mask: Uint8Array | null = null) => {
    setSelectionRect(rect);
    setSelectionMask(rect ? mask : null);
  };
  const applySelection = (next: Selection | null): void =>
    setSelection(next?.rect ?? null, next?.mask ?? null);
  const currentSelection: Selection | null = selection
    ? { rect: selection, mask: selectionMask }
    : null;
  const [floating, setFloatingState] = useState<Floating | null>(null);
  const [brush, setBrush] = useState<BrushOptions>(DEFAULT_BRUSH);
  const [tileMode, setTileMode] = useState<TileMode>("none");
  /** The slice open in the slice dialog. */
  const [editingSlice, setEditingSlice] = useState<string | null>(null);
  /** Rotate and scale is open: the floating pixels as they were, and whether it lifted them. */
  const [rotating, setRotating] = useState<{
    base: Floating;
    lifted: boolean;
  } | null>(null);
  /** The outline or adjust colours dialog, when it is open. */
  const [effect, setEffect] = useState<EffectDraft | null>(null);
  /** The tile the tile tool places on a tilemap layer. */
  const [selectedTile, setSelectedTile] = useState(1);
  /** How the tile tool turns the tile it places, as flip flags. */
  const [tileOrientation, setTileOrientation] = useState(0);
  /** What Copy and Cut took, for Paste. Kept in the page, not the system clipboard. */
  const clipboardRef = useRef<{
    grid: PixelGrid;
    source: PixelSource;
  } | null>(null);
  /** Cels copied from the timeline, and whether they, not pixels, were copied last. */
  const celClipboardRef = useRef<CelBlock | null>(null);
  const pasteCelsRef = useRef(false);
  const [loopTag, setLoopTag] = useState<string | null>(null);
  const [speed, setSpeed] = useState(1);
  const [celRange, setCelRange] = useState<CelRange | null>(null);
  const [spaceHeld, setSpaceHeld] = useState(false);
  const [dialog, setDialog] = useState<
    "new" | "size" | "export" | "settings" | "agents" | null
  >(null);
  const { sprite, settings } = state;
  const opener = useFileOpener(client);
  const drop = useFileDrop(opener);
  const viewport = useViewport(sprite?.width ?? 0, sprite?.height ?? 0);
  const titleBar = useWindowTitleBar();
  // The website's live demo keeps the page's own look.
  useDocumentTheme(settings.editor.theme, !embedded);
  const project = state.hello?.projectDirectory;

  // A selection can outlive what it points at: an agent may delete the layer or frame.
  const activeLayer =
    sprite?.layers.find((layer) => layer.id === selectedLayer)?.id ??
    [...(sprite?.layers ?? [])].reverse().find((layer) => !layer.group)?.id ??
    "";
  const activeFrame =
    sprite?.frames.find((frame) => frame.id === selectedFrame)?.id ??
    sprite?.frames[0]?.id ??
    "";
  const activeTileset = sprite && tilesetOfLayer(sprite, activeLayer);
  const placedTile = activeTileset
    ? Math.min(selectedTile, activeTileset.tiles.length - 1)
    : selectedTile;
  const paletteSize = sprite?.palette.colors.length ?? 0;
  const colorMode = sprite?.colorMode ?? "indexed";
  // Drawing colours are stored as the sprite stores pixels: indices, or RGBA words.
  const direct = isDirectColor(colorMode);
  const primary = direct || primaryChoice < paletteSize ? primaryChoice : 1;
  const secondary =
    direct || secondaryChoice < paletteSize ? secondaryChoice : 0;
  // When the colour mode changes, the drawing colours and any lifted pixels change with
  // the document, so they keep their colours. Copied pixels are converted when pasted.
  const modeRef = useRef(colorMode);
  useEffect(() => {
    const from = modeRef.current;
    modeRef.current = colorMode;
    if (from === colorMode || !sprite) {
      return;
    }
    const palette = sprite.palette.colors;
    const convert = (pixels: PixelData): PixelData =>
      convertPixels(pixels, from, colorMode, palette);
    const one = (value: number): number =>
      convert(blankPixels(from, 1).fill(value))[0];
    setPrimary(one);
    setSecondary(one);
    setFloatingState(
      (current) =>
        current && {
          ...current,
          ...mapGrids(current, (grid) => ({
            ...grid,
            pixels: convert(grid.pixels),
          })),
        },
    );
  }, [colorMode, sprite]);
  const frameCount = sprite?.frames.length ?? 0;
  const canPlay = frameCount > 1;
  const playingFrame = usePlayback(sprite, playing && canPlay, activeFrame, {
    loopTag,
    speed,
  });
  // A range holds positions, which mean other cels once layers or frames change.
  const shapeKey = `${sprite?.id}:${sprite?.layers.map((layer) => layer.id).join(",")}:${sprite?.frames.map((frame) => frame.id).join(",")}`;
  // biome-ignore lint/correctness/useExhaustiveDependencies: shapeKey stands for the layer and frame order.
  useEffect(() => {
    setCelRange(null);
  }, [shapeKey]);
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
        selectionMask: selectionMask ? encodeMask(selectionMask) : undefined,
      });
    }
  }, [client, activeLayer, activeFrame, primary, selectionKey, selectionMask]);

  const target = { layer: activeLayer, frame: activeFrame };
  const activeCel = sprite?.cels.get(celKey(target));
  /** With several frames selected, edits go to the active layer's cel on each of them. */
  const multiFrames = sprite
    ? editedFrames(
        celRange,
        sprite.layers.findIndex((layer) => layer.id === activeLayer),
        sprite.frames.findIndex((frame) => frame.id === activeFrame),
      )
    : null;
  const targets = sprite ? editTargets(sprite, celRange, target) : [target];
  const targetsKey = targets.map(celKey).join(" ");
  // biome-ignore lint/correctness/useExhaustiveDependencies: revision stands for in-place changes, and targetsKey for the targets.
  const effectResult = useMemo(
    () =>
      effect && sprite
        ? runEffect(
            sprite,
            targets,
            selection
              ? { ...selection, mask: selectionMask ?? undefined }
              : undefined,
            effect,
          )
        : null,
    [effect, sprite, state.revision, targetsKey, selection, selectionMask],
  );
  /** What the canvas and the preview show: the open dialog's result, before it is applied. */
  const shownSprite = effectResult?.preview ?? sprite;
  const effectScope = `${
    selection
      ? "the selection"
      : `"${sprite?.layers.find((layer) => layer.id === activeLayer)?.name ?? ""}"`
  }${multiFrames ? ` in ${framesLabel(multiFrames)}` : selection ? "" : " in this frame"}`;

  /** Floating pixels move the selection with them, so the agent sees where they are. */
  const setFloating = (next: Floating | null): void => {
    setFloatingState(next);
    if (next && sprite) {
      applySelection(floatingSelection(next, sprite.width, sprite.height));
    }
  };

  /** Places floating pixels as one edit, keeping the selection around where they landed. */
  const commitFloating = (): void => {
    setFloatingState(null);
    if (!floating || !sprite) {
      return;
    }
    client.submitStrokes(floating.label, floatingStrokes(floating, sprite));
    applySelection(floatingSelection(floating, sprite.width, sprite.height));
  };

  const cancelFloating = (): void => {
    setFloatingState(null);
    setSelection(floating?.source ?? null, floating?.sourceMask ?? null);
  };

  const applyEffect = (): void => {
    setEffect(null);
    if (!effectResult || effectResult.ops.length === 0) {
      return;
    }
    const strokes = effectResult.ops.flatMap((op) =>
      op.type === "set_pixels" ? [op] : [],
    );
    if (strokes.length === effectResult.ops.length) {
      // Shown at once, as a stroke is, without waiting for the server.
      client.submitStrokes(effectResult.label, strokes);
    } else {
      client.submit(
        acrossCels(effectResult.label, strokes.length),
        effectResult.ops,
      );
    }
  };

  const changeTool = (next: Tool): void => {
    if (floating && !isSelectTool(next) && next !== "hand") {
      commitFloating();
    }
    setTool(next);
  };

  /** The cels edits go to, the active one first; null on a group, which has no pixels. */
  const cels = (): [EditedCel, ...EditedCel[]] | null => {
    const [first, ...others] = sprite ? editedCels(sprite, targets) : [];
    return activeCel && first ? [first, ...others] : null;
  };

  /** Copies pixels to the page's clipboard and, as a PNG, to the system's. */
  const copyGrid = (grid: PixelGrid): void => {
    if (!sprite) {
      return;
    }
    clipboardRef.current = { grid, source: pixelSource(sprite) };
    pasteCelsRef.current = false;
    void writeGridToClipboard(grid, sprite.palette);
  };

  const edit = {
    copy(): boolean {
      if (floating) {
        copyGrid(floating.grid);
        return true;
      }
      if (sprite && celRange && rangeSize(celRange) > 1) {
        celClipboardRef.current = copyCels(sprite, celRange);
        pasteCelsRef.current = true;
        void markClipboard("Motif cels");
        return true;
      }
      if (!sprite || !activeCel) {
        return false;
      }
      copyGrid(
        liftSelection(
          activeCel.pixels,
          sprite.width,
          currentSelection ?? {
            rect: { x: 0, y: 0, width: sprite.width, height: sprite.height },
            mask: null,
          },
        ),
      );
      return true;
    },
    /** Erases the selection, or the floating pixels and the place they came from. */
    erase(label: string): void {
      if (!sprite) {
        return;
      }
      const eraseFrom = (
        from: readonly CelTarget[],
        rect: Rect,
        mask: Uint8Array | null = null,
      ): void =>
        client.submitStrokes(
          label,
          editedCels(sprite, from).map((cel) => ({
            target: cel.target,
            pixels: clearWrites(cel.pixels, sprite.width, rect, mask),
          })),
        );
      if (floating) {
        setFloatingState(null);
        const { source, sourceMask } = floating;
        if (source) {
          eraseFrom(floatingTargets(floating), source, sourceMask);
        }
        return;
      }
      if (selection && activeCel) {
        eraseFrom(targets, selection, selectionMask);
      }
    },
    cut(): void {
      if (celRange && rangeSize(celRange) > 1) {
        return;
      }
      if ((floating || selection) && edit.copy()) {
        edit.erase("Cut");
      }
    },
    paste(): void {
      const cels = celClipboardRef.current;
      if (pasteCelsRef.current && cels && sprite) {
        if (floating) {
          commitFloating();
        }
        const ops = pasteCelOps(sprite, cels, {
          layer: sprite.layers.findIndex((layer) => layer.id === activeLayer),
          frame: sprite.frames.findIndex((frame) => frame.id === activeFrame),
        });
        if (ops.length > 0) {
          const count = cels.rows.length * (cels.rows[0]?.length ?? 0);
          client.submit(`Paste ${count} cels`, ops);
        }
        return;
      }
      edit.pasteCopied();
    },
    /** Pastes what Copy took, in the colours it had there. */
    pasteCopied(): void {
      const copied = clipboardRef.current;
      if (copied && sprite) {
        const { grid, source } = copied;
        edit.pasteGrid({
          ...grid,
          pixels: pixelsForSprite(grid.pixels, source, sprite),
        });
      }
    },
    /**
     * A picture pasted from another app: Motif's own copy when it is the same picture,
     * otherwise its colours, matched to the palette in an indexed sprite.
     */
    pasteImage(image: {
      width: number;
      height: number;
      rgba: Uint8ClampedArray;
    }): void {
      if (!sprite) {
        return;
      }
      const own = clipboardRef.current;
      if (
        own &&
        !pasteCelsRef.current &&
        sameImage(
          image,
          own.grid,
          gridToRgba(own.grid, { colors: [...own.source.palette] }),
        )
      ) {
        edit.pasteCopied();
        return;
      }
      pasteCelsRef.current = false;
      edit.pasteGrid({
        width: image.width,
        height: image.height,
        pixels: rgbaToPixels(
          sprite.colorMode,
          sprite.palette.colors,
          image.rgba,
        ),
      });
    },
    pasteGrid(grid: PixelGrid): void {
      // A group layer has no pixels to paste on.
      if (!sprite || !activeCel || isGridEmpty(grid)) {
        return;
      }
      if (floating) {
        commitFloating();
      }
      const at = selection ?? {
        x: Math.floor((sprite.width - grid.width) / 2),
        y: Math.floor((sprite.height - grid.height) / 2),
      };
      setFloating({
        target,
        grid,
        x: at.x,
        y: at.y,
        source: null,
        label: "Paste",
        others: targets.slice(1).map((other) => ({ target: other, grid })),
      });
      setTool("select");
    },
    /** Flips or rotates the floating pixels, the selection, or else the whole cel, in place. */
    transform(transform: Transform): void {
      if (floating) {
        setFloating(transformFloating(floating, transform));
        return;
      }
      const lifting = cels();
      if (!sprite || !lifting) {
        return;
      }
      const turned = transformFloating(
        liftFloating(
          lifting,
          sprite.width,
          currentSelection ?? {
            rect: { x: 0, y: 0, width: sprite.width, height: sprite.height },
            mask: null,
          },
          false,
          TRANSFORM_LABELS[transform],
        ),
        transform,
      );
      client.submitStrokes(turned.label, floatingStrokes(turned, sprite));
      if (selection) {
        applySelection(floatingSelection(turned, sprite.width, sprite.height));
      }
    },
    /** Opens rotate and scale on the floating pixels, the selection, or else the whole cel. */
    rotateScale(): void {
      if (floating) {
        setRotating({ base: floating, lifted: false });
        return;
      }
      const lifting = cels();
      if (!sprite || !lifting) {
        return;
      }
      const lifted = liftFloating(
        lifting,
        sprite.width,
        currentSelection ?? {
          rect: { x: 0, y: 0, width: sprite.width, height: sprite.height },
          mask: null,
        },
        false,
        "Rotate and scale",
      );
      if (
        isGridEmpty(lifted.grid) &&
        lifted.others?.every(({ grid }) => isGridEmpty(grid))
      ) {
        return;
      }
      setFloating(lifted);
      setRotating({ base: lifted, lifted: true });
    },
    /** Opens the outline or adjust colours dialog, on the selection or else the whole cel. */
    openEffect(kind: EffectDraft["kind"]): void {
      if (!sprite || !activeCel) {
        return;
      }
      if (floating) {
        commitFloating();
      }
      setPlaying(false);
      setEffect(
        kind === "outline"
          ? {
              kind,
              color: primary || swatchColor(sprite, 1),
              placement: "outside",
              corners: false,
            }
          : {
              kind,
              hue: 0,
              saturation: 0,
              lightness: 0,
              // Someone who selected a part means that part.
              scope:
                sprite.colorMode === "indexed" &&
                !selection &&
                !floating &&
                !multiFrames
                  ? "palette"
                  : "pixels",
            },
      );
    },
    /** Arrow keys: moves floating pixels, or lifts the selection's pixels and moves them. */
    nudge(dx: number, dy: number): boolean {
      if (floating) {
        setFloating({ ...floating, x: floating.x + dx, y: floating.y + dy });
        return true;
      }
      const lifting = cels();
      if (!isSelectTool(tool) || !currentSelection || !sprite || !lifting) {
        return false;
      }
      const lifted = liftFloating(
        lifting,
        sprite.width,
        currentSelection,
        false,
      );
      setFloating({ ...lifted, x: lifted.x + dx, y: lifted.y + dy });
      return true;
    },
    selectAll(): void {
      if (!sprite) {
        return;
      }
      if (floating) {
        commitFloating();
      }
      setSelection({ x: 0, y: 0, width: sprite.width, height: sprite.height });
    },
    deselect(): void {
      if (floating) {
        commitFloating();
      }
      setSelection(null);
    },
    /** Escape: lets go of the selection, or else of the selected frames. */
    escape(): void {
      if (floating) {
        cancelFloating();
      } else if (selection) {
        setSelection(null);
      } else {
        setCelRange(null);
      }
    },
    invertSelection(): void {
      if (!sprite) {
        return;
      }
      const { width, height } = sprite;
      if (floating) {
        commitFloating();
      }
      applySelection(
        invertSelection(
          floating
            ? floatingSelection(floating, width, height)
            : currentSelection,
          width,
          height,
        ),
      );
    },
    commit: commitFloating,
    cancel: cancelFloating,
    floating: floating !== null,
    brushSize(step: number): void {
      setBrush((current) => ({
        ...current,
        size: clampBrushSize(current.size + step),
      }));
    },
    changeTool,
  };
  const editRef = useRef(edit);
  editRef.current = edit;

  // Floating pixels belong to the cels they were lifted from: switching away places them, as
  // does selecting other frames. While they are being turned, that waits for the dialog.
  const floatingKey = floating
    ? floatingTargets(floating).map(celKey).join(" ")
    : "";
  // biome-ignore lint/correctness/useExhaustiveDependencies: only a change of cels places the pixels.
  useEffect(() => {
    if (floatingKey && floatingKey !== targetsKey && !rotating) {
      editRef.current.commit();
    }
  }, [targetsKey]);
  // A new or opened document has none of the floating pixels' cels, and after a resize
  // the selection may lie outside the canvas.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only a new document drops them.
  useEffect(() => {
    setFloatingState(null);
    setRotating(null);
    setEffect(null);
    setSelection(null);
  }, [sprite?.id, sprite?.width, sprite?.height]);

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

  const openExport = (): void => {
    // As when switching layers, floating pixels are placed first, so the export has them.
    if (floating) {
      commitFloating();
    }
    setDialog("export");
  };
  const openExportRef = useRef(openExport);
  openExportRef.current = openExport;

  // The desktop app's Settings… and Export… menu items ask for the dialogs with these events.
  useEffect(() => {
    const openSettings = (): void => setDialog("settings");
    const openFromMenu = (): void => {
      // A dialog that is already open stays, as with the shortcut.
      if (!document.querySelector("dialog[open]")) {
        openExportRef.current();
      }
    };
    window.addEventListener("motif:open-settings", openSettings);
    window.addEventListener("motif:open-export", openFromMenu);
    return () => {
      window.removeEventListener("motif:open-settings", openSettings);
      window.removeEventListener("motif:open-export", openFromMenu);
    };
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
      const actions = editRef.current;
      if (command) {
        if (key === "z" && actions.floating && !event.shiftKey) {
          // Undoing while pixels float puts them back where they were.
          event.preventDefault();
          actions.cancel();
        } else if (key === "z") {
          event.preventDefault();
          event.shiftKey ? client.redo() : client.undo();
        } else if (key === "e" && event.shiftKey) {
          event.preventDefault();
          openExportRef.current();
        } else if (key === "y") {
          event.preventDefault();
          client.redo();
        } else if (key === "'") {
          event.preventDefault();
          client.updateSettings({
            editor: { showGrid: !settingsRef.current.editor.showGrid },
          });
        } else if (key === "c") {
          event.preventDefault();
          actions.copy();
        } else if (key === "x") {
          event.preventDefault();
          actions.cut();
        } else if (key === "v") {
          // Left to the paste event, which can read pictures from other apps.
        } else if (key === "a") {
          event.preventDefault();
          actions.selectAll();
        } else if (key === "d") {
          event.preventDefault();
          actions.deselect();
        } else if (key === "i" && event.shiftKey && !event.altKey) {
          event.preventDefault();
          actions.invertSelection();
        } else if (key === "u" && !event.shiftKey && !event.altKey) {
          event.preventDefault();
          actions.openEffect("adjust");
        }
        return;
      }
      if (event.altKey) {
        return;
      }
      const arrows: Record<string, [number, number]> = {
        arrowleft: [-1, 0],
        arrowright: [1, 0],
        arrowup: [0, -1],
        arrowdown: [0, 1],
      };
      const arrow = arrows[key];
      if (arrow) {
        const step = event.shiftKey ? 8 : 1;
        if (actions.nudge(arrow[0] * step, arrow[1] * step)) {
          event.preventDefault();
        }
        return;
      }
      if (event.shiftKey && key === "t") {
        event.preventDefault();
        actions.rotateScale();
        return;
      }
      if (event.shiftKey && key === "o") {
        event.preventDefault();
        actions.openEffect("outline");
        return;
      }
      if (event.shiftKey && (key === "h" || key === "v" || key === "r")) {
        actions.transform(
          key === "h"
            ? "flip_horizontal"
            : key === "v"
              ? "flip_vertical"
              : "rotate_cw",
        );
        return;
      }
      if (key === "delete" || key === "backspace") {
        event.preventDefault();
        actions.erase("Delete");
        return;
      }
      if (key === "[" || key === "]") {
        actions.brushSize(key === "[" ? -1 : 1);
        return;
      }
      if (key === " ") {
        event.preventDefault();
        setSpaceHeld(true);
        return;
      }
      const toolKey = toolForKey(key);
      if (toolKey) {
        actions.changeTool(toolKey);
      } else if (key === "x") {
        const { primary: first, secondary: second } = shortcutState.current;
        setPrimary(second);
        setSecondary(first);
      } else if (key === "escape") {
        actions.escape();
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
        if (actions.floating) {
          // A frame clicked last still has focus; Enter would click it and drop the others.
          event.preventDefault();
          actions.commit();
        } else {
          setPlaying((value) => !value);
        }
      }
    };
    const onKeyUp = (event: KeyboardEvent): void => {
      if (event.key === " ") {
        setSpaceHeld(false);
      }
    };
    const onBlur = (): void => setSpaceHeld(false);
    window.addEventListener("keydown", onKeyDown);
    const onPaste = (event: ClipboardEvent): void => {
      if (isTyping(event.target) || document.querySelector("dialog[open]")) {
        return;
      }
      event.preventDefault();
      const actions = editRef.current;
      const file = pastedImage(event.clipboardData);
      if (!file) {
        actions.paste();
        return;
      }
      decodeImageFile(file).then(
        (image) => editRef.current.pasteImage(image),
        () => editRef.current.paste(),
      );
    };
    window.addEventListener("paste", onPaste);
    // The desktop app's Edit menu sends these instead of key presses.
    const onCopy = (event: ClipboardEvent): void => {
      if (isTyping(event.target) || document.querySelector("dialog[open]")) {
        return;
      }
      event.preventDefault();
      if (event.type === "cut") {
        editRef.current.cut();
      } else {
        editRef.current.copy();
      }
    };
    window.addEventListener("copy", onCopy);
    window.addEventListener("cut", onCopy);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("paste", onPaste);
      window.removeEventListener("copy", onCopy);
      window.removeEventListener("cut", onCopy);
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
        changeTool("pencil");
      }
    }
  };

  // The timeline skips renders while its props stay the same, so these must not change.
  const selectCel = useCallback(
    ({ layer, frame }: { layer?: string; frame?: string }): void => {
      if (layer) {
        setSelectedLayer(layer);
      }
      if (frame) {
        setPlaying(false);
        setSelectedFrame(frame);
      }
    },
    [],
  );
  const togglePlay = useCallback(() => setPlaying((value) => !value), []);
  const toggleOnion = useCallback(
    () =>
      client.updateSettings({
        onion: { enabled: !settingsRef.current.onion.enabled },
      }),
    [client],
  );

  const layerName = sprite?.layers.find(
    (layer) => layer.id === activeLayer,
  )?.name;
  const hoverColor =
    hover && sprite ? (colorHex(sprite, hover.color) ?? undefined) : undefined;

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
            aria-label="New…"
            title="Start a new, empty sprite"
            onClick={() => setDialog("new")}
          >
            <FilePlus size={24} aria-hidden />
            <span className="text-button-label">New…</span>
          </button>
          <OpenFileButton opener={opener} />
          <button
            type="button"
            className="text-button"
            aria-label="Export…"
            title={`Save as a PNG, sprite sheet, GIF or Aseprite file (${SHIFT_MOD}E)`}
            disabled={!sprite}
            onClick={openExport}
          >
            <Download size={24} aria-hidden />
            <span className="text-button-label">Export…</span>
          </button>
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
              {state.tabs ? (
                <DocumentTabs
                  documents={state.tabs.documents}
                  active={state.tabs.active}
                  onSwitch={(id) => {
                    // As when switching layers, floating pixels are placed first.
                    if (floating) {
                      commitFloating();
                    }
                    setSelection(null);
                    client.switchDocument(id);
                  }}
                  onClose={(document) => {
                    if (
                      window.confirm(
                        `Close ${document.name}? Its drawing and history are discarded, for you and any connected agent.`,
                      )
                    ) {
                      client.closeDocument(document.id);
                    }
                  }}
                  onNew={() => setDialog("new")}
                />
              ) : (
                <span className="sprite-name">{sprite.name}</span>
              )}
              <button
                type="button"
                className="sprite-size"
                title="Change the canvas size"
                onClick={() => setDialog("size")}
              >
                {sprite.width}×{sprite.height}
              </button>
              <ColorModeSelect
                className="color-mode"
                value={sprite.colorMode}
                onChange={(mode) => {
                  if (floating) {
                    commitFloating();
                  }
                  const lost = colorsLostToIndexed(sprite);
                  client.submit(
                    mode === "indexed" && lost > 0
                      ? `Convert to indexed (${lost} colours merged)`
                      : `Convert to ${COLOR_MODE_LABELS[mode]}`,
                    colorModeOps(sprite, mode),
                  );
                }}
              />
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
          <span
            className={
              tileMode === "none" ? "tile-mode-field" : "tile-mode-field on"
            }
          >
            <span className="tile-mode-icon" aria-hidden>
              <Grid2x2 size={24} />
            </span>
            <select
              className="option-select tile-mode"
              value={tileMode}
              aria-label="Tile mode"
              title="Tile mode: repeat the sprite around the canvas to check a seamless pattern. Drawing wraps around the edges."
              onChange={(event) => setTileMode(event.target.value as TileMode)}
            >
              <option value="none">No tiling</option>
              <option value="both">Tile both ways</option>
              <option value="x">Tile across</option>
              <option value="y">Tile down</option>
            </select>
          </span>
          <span className="divider" />
          <IconButton
            icon={ZoomOut}
            className="zoom-step"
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
            className="zoom-step"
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
          <span className="connection-label">
            {state.status === "open"
              ? "Live"
              : state.status === "connecting"
                ? "Connecting"
                : "Offline"}
          </span>
        </span>
      </header>

      <ToolRail
        tool={tool}
        onToolChange={changeTool}
        colors={sprite ?? null}
        primary={primary}
        secondary={secondary}
        onSwap={() => {
          setPrimary(secondary);
          setSecondary(primary);
        }}
      />

      <ToolOptions
        tool={tool}
        brush={brush}
        onBrushChange={(change) =>
          setBrush((current) => ({ ...current, ...change }))
        }
        transformScope={
          floating ? "floating" : selection ? "selection" : "layer"
        }
        onTransform={edit.transform}
        onRotateScale={edit.rotateScale}
        onOutline={() => edit.openEffect("outline")}
        onAdjustColors={() => edit.openEffect("adjust")}
        onInvertSelection={edit.invertSelection}
      />

      {sprite ? (
        <CanvasView
          client={client}
          state={state}
          sprite={shownSprite ?? sprite}
          target={target}
          targets={targets}
          playingFrame={playingFrame}
          tool={tool}
          panning={spaceHeld}
          primary={primary}
          secondary={secondary}
          selection={currentSelection}
          onSelectionChange={applySelection}
          brush={brush}
          floating={floating}
          onFloatingChange={setFloating}
          onCommitFloating={commitFloating}
          onPick={pick}
          onHover={setHover}
          viewport={viewport}
          settings={settings}
          embedded={embedded}
          tileMode={tileMode}
          onEditSlice={setEditingSlice}
          selectedTile={
            placedTile === 0 || !activeTileset
              ? placedTile
              : (placedTile |
                  orientationFor(activeTileset, tileOrientation)) >>>
                0
          }
        />
      ) : (
        <div className="canvas-area empty" ref={viewport.containerRef}>
          {STATUS_TEXT[state.status]}
        </div>
      )}

      <aside className="sidebar">
        {sprite && (
          <>
            <PreviewPanel
              sprite={shownSprite ?? sprite}
              revision={state.revision}
            />
            <PalettePanel
              client={client}
              sprite={sprite}
              palette={sprite.palette}
              primary={primary}
              secondary={secondary}
              onPick={pick}
            />
            {activeTileset && (
              <TilesPanel
                client={client}
                sprite={sprite}
                tileset={activeTileset}
                selected={placedTile}
                onSelect={setSelectedTile}
                orientation={tileOrientation}
                onOrient={setTileOrientation}
              />
            )}
          </>
        )}
        <SidePanels
          client={client}
          state={state}
          onConnectAgent={embedded ? undefined : () => setDialog("agents")}
        />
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
          onSelect={selectCel}
          onTogglePlay={togglePlay}
          loopTag={
            loopTag && sprite.tags.some((tag) => tag.name === loopTag)
              ? loopTag
              : null
          }
          onLoopTagChange={setLoopTag}
          speed={speed}
          onSpeedChange={setSpeed}
          range={celRange}
          onRangeChange={setCelRange}
          onToggleOnion={toggleOnion}
        />
      )}

      <OpenedNotice client={client} />
      {opener.dialog}

      {dialog === "new" && (
        <NewSpriteDialog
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
      {rotating && (
        <TransformDialog
          onChange={(options) => {
            try {
              setFloating(rotateScaleFloating(rotating.base, options));
              return true;
            } catch (error) {
              if (error instanceof MotifError) {
                return false;
              }
              throw error;
            }
          }}
          onApply={() => {
            setRotating(null);
            commitFloating();
          }}
          onCancel={() => {
            setRotating(null);
            if (rotating.lifted) {
              cancelFloating();
            } else {
              setFloating(rotating.base);
            }
          }}
        />
      )}
      {sprite && effect?.kind === "outline" && effectResult && (
        <OutlineDialog
          sprite={sprite}
          draft={effect}
          result={effectResult}
          scope={effectScope}
          onChange={setEffect}
          onApply={applyEffect}
          onClose={() => setEffect(null)}
        />
      )}
      {sprite && effect?.kind === "adjust" && effectResult && (
        <AdjustDialog
          sprite={sprite}
          draft={effect}
          result={effectResult}
          scope={effectScope}
          selected={selection !== null}
          frames={multiFrames ? framesLabel(multiFrames) : null}
          onChange={setEffect}
          onApply={applyEffect}
          onClose={() => setEffect(null)}
        />
      )}
      {(() => {
        const slice = sprite?.slices.find(
          (candidate) => candidate.name === editingSlice,
        );
        return (
          slice && (
            <SliceDialog
              key={slice.name}
              slice={slice}
              onClose={() => setEditingSlice(null)}
              onDelete={() => {
                setEditingSlice(null);
                client.submit(`Remove slice ${slice.name}`, [
                  { type: "remove_slice", name: slice.name },
                ]);
              }}
              onSave={(change) => {
                setEditingSlice(null);
                client.submit(`Change slice ${slice.name}`, [
                  { type: "set_slice", name: slice.name, ...change },
                ]);
              }}
            />
          )
        );
      })()}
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

      {dialog === "export" && sprite && (
        <ExportDialog
          // Another document, such as one an agent opens, has other frames and tags.
          key={sprite.id}
          client={client}
          state={state}
          sprite={sprite}
          activeFrame={activeFrame}
          downloadOnly={embedded}
          onClose={() => setDialog(null)}
        />
      )}

      {(dialog === "settings" || dialog === "agents") && sprite && (
        <SettingsDialog
          openTab={dialog === "agents" ? "agents" : undefined}
          client={client}
          state={state}
          sprite={sprite}
          onClose={() => setDialog(null)}
          onChangeSize={() => setDialog("size")}
          onExport={openExport}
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
            {multiFrames && <span>Editing {framesLabel(multiFrames)}</span>}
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
                  : sprite
                    ? colorLabel(sprite, hover.color)
                    : ""}
              </span>
            </>
          )}
        </span>
      </footer>
    </div>
  );
}
