import {
  type CelKey,
  type CelTarget,
  celKey,
  flattenFrame,
  floodFill,
  isLayerShown,
  type PixelData,
  type Point,
  type Rect,
  type Sprite,
  tileFlips,
  tileId,
  tilesetOfLayer,
} from "@motif/core";
import type { Settings } from "@motif/session";
import { useEffect, useRef, useState } from "react";
import { colorRamp } from "../palette/sprite-colors";
import {
  containsPoint,
  type Floating,
  floatingBounds,
  floatingWrites,
  liftFloating,
} from "../selection/floating";
import {
  isSelected,
  lassoSelection,
  type Selection,
  selectionOutline,
  selectionPixels,
  subtractSelections,
  unionSelections,
  wandSelection,
} from "../selection/mask";
import {
  acrossCels,
  type DocumentClient,
  type DocumentState,
  type PendingStroke,
} from "../session/document-client";
import { TileGridOverlay } from "../tilemap/tile-grid-overlay";
import { editedCels } from "../timeline/edit-targets";
import {
  type BrushOptions,
  brushFootprint,
  constrainSquare,
  extendPath,
  mirrorPoints,
  pixelPerfect,
  rectBetween,
  shapePoints,
  stampBrush,
} from "../tools/brush";
import { ditherHit, gradientColor, shadeColor } from "../tools/ink";
import { insideCanvas, linePoints } from "../tools/shapes";
import { isSelectTool, strokeLabel, type Tool } from "../tools/tools";
import { AgentCursors } from "./agent-cursors";
import { composeOnion } from "./onion";
import { SliceOverlay } from "./slice-overlay";
import type { Viewport } from "./use-viewport";

export interface HoverInfo extends Point {
  /** The colour showing at this pixel, across visible layers: an index, or an RGBA word. */
  color: number;
}

interface CanvasViewProps {
  client: DocumentClient;
  state: DocumentState;
  sprite: Sprite;
  /** The cel on screen, which edits go to. */
  target: { layer: string; frame: string };
  /** Every cel edits go to: `target`, then the same layer on the other selected frames. */
  targets: readonly CelTarget[];
  /** Set during playback: the frame to show instead, and the canvas takes no edits. */
  playingFrame: string | null;
  tool: Tool;
  /** Space is held: any drag moves the view. */
  panning: boolean;
  primary: number;
  secondary: number;
  /** The selection; strokes and fills stay inside it. */
  selection: Selection | null;
  onSelectionChange(selection: Selection | null): void;
  brush: BrushOptions;
  /** Pixels lifted or pasted that hang over the canvas until they are placed. */
  floating: Floating | null;
  onFloatingChange(floating: Floating | null): void;
  /** Places the floating pixels as one edit. */
  onCommitFloating(): void;
  onPick(color: number, secondary: boolean): void;
  onHover(hover: HoverInfo | null): void;
  /** The slice tool clicked a slice: open it for editing. */
  onEditSlice(name: string): void;
  /** The grid cell the tile tool places on a tilemap layer: a tile and its flips; 0 clears. */
  selectedTile?: number;
  viewport: Viewport;
  settings: Settings;
  /** Embedded in another page: the wheel scrolls that page until the canvas is clicked. */
  embedded?: boolean;
  /** Repeats the sprite around the canvas to check a seamless pattern; drawing wraps. */
  tileMode?: TileMode;
}

/** Which way the canvas repeats in tile mode. */
export type TileMode = "none" | "x" | "y" | "both";

/** Tools whose strokes follow the pointer across the edge and wrap pixel by pixel. */
const STROKE_TOOLS: readonly Tool[] = [
  "pencil",
  "eraser",
  "line",
  "rect",
  "ellipse",
];

type Pixel = PendingStroke["pixels"][number];

/** A stroke being drawn: the freehand path so far, or the current shape of a line, rectangle or ellipse. */
interface Stroke {
  tool: Tool;
  color: number;
  start: Point;
  /** The pointer's latest pixel; the far corner of a shape. */
  last: Point;
  /** Freehand tools: every pixel the pointer passed through, in order. */
  path: Point[];
  /** Shapes: Shift is held, so the box stays square. */
  square: boolean;
  /** The other drawing colour: dithering puts it in the pattern's gaps. */
  alt: number;
  /** Drawn with the right button: shading steps back along the ramp. */
  back: boolean;
  /** The palette run that shading and gradients step through. */
  ramp: number[];
  /** The cel as it was when the stroke began, which shading reads. */
  base: PixelData | null;
  /** Gradient: the pixels it fills. */
  region: Point[];
  pixels: Pixel[];
}

/** How a new selection joins the one there was: added to it, or taken out of it. */
type CombineSelections = typeof unionSelections;

type Drag =
  | { kind: "stroke" }
  | {
      kind: "select";
      start: Point;
      base: Selection | null;
      combine: CombineSelections;
    }
  | {
      kind: "lasso";
      points: Point[];
      base: Selection | null;
      combine: CombineSelections;
    }
  | { kind: "move"; grab: Point; origin: Point }
  | { kind: "pan"; x: number; y: number }
  | { kind: "pick"; secondary: boolean }
  | { kind: "slice"; start: Point; end: Point }
  | {
      kind: "tiles";
      tile: number;
      /** The pointer's latest pixel, before wrapping. */
      last: Point;
      cells: Map<string, [number, number]>;
    };

/** The grid is drawn only once cells are big enough for lines not to swamp the art. */
const MIN_GRID_SCALE = 6;

/** The sprite with not-yet-committed strokes drawn in, for display only. */
function withOverlay(
  sprite: Sprite,
  key: CelKey,
  strokes: readonly Pixel[][],
): Sprite {
  const cel = sprite.cels.get(key);
  if (!cel || strokes.every((stroke) => stroke.length === 0)) {
    return sprite;
  }
  const pixels = cel.pixels.slice();
  for (const stroke of strokes) {
    for (const pixel of stroke) {
      pixels[pixel.y * sprite.width + pixel.x] = pixel.color;
    }
  }
  return { ...sprite, cels: new Map(sprite.cels).set(key, { pixels }) };
}

/** The palette index on top at one pixel, as `compositeIndices` would give it, without compositing the whole frame. */
function visibleColorAt(
  sprite: Sprite,
  frameId: string,
  index: number,
): number {
  for (let layer = sprite.layers.length - 1; layer >= 0; layer--) {
    const { id, opacity } = sprite.layers[layer];
    const color = sprite.cels.get(celKey({ layer: id, frame: frameId }))
      ?.pixels[index];
    if (isLayerShown(sprite.layers, layer) && opacity > 0 && color) {
      return color;
    }
  }
  return 0;
}

/** Copies the drawn frame around itself, for tile mode: 3 wide, 3 tall, or 3 by 3. */
function drawTiles(
  tiles: HTMLCanvasElement | null,
  source: HTMLCanvasElement | null,
  mode: TileMode,
): void {
  const context = tiles?.getContext("2d");
  if (!tiles || !source || !context || mode === "none") {
    return;
  }
  const { width, height } = source;
  context.clearRect(0, 0, tiles.width, tiles.height);
  const across = mode === "y" ? 1 : 3;
  const down = mode === "x" ? 1 : 3;
  for (let row = 0; row < down; row++) {
    for (let column = 0; column < across; column++) {
      // The middle is the canvas itself.
      if (column === (across - 1) / 2 && row === (down - 1) / 2) {
        continue;
      }
      context.drawImage(source, column * width, row * height);
    }
  }
}

function drawFrame(
  canvas: HTMLCanvasElement | null,
  sprite: Sprite,
  frameId: string,
): void {
  const context = canvas?.getContext("2d");
  if (!context) {
    return;
  }
  const image = context.createImageData(sprite.width, sprite.height);
  // The canvas shows reference layers; exports and the preview leave them out.
  flattenFrame(sprite, frameId, image.data, { includeReference: true });
  context.putImageData(image, 0, 0);
}

/** Wheel distance that makes one zoom step; trackpad pinches report much smaller deltas. */
const WHEEL_STEP = 60;
const PINCH_STEP = 12;

export function CanvasView({
  client,
  state,
  sprite,
  target,
  targets,
  playingFrame,
  tool,
  panning,
  primary,
  secondary,
  selection,
  onSelectionChange,
  brush,
  floating,
  onFloatingChange,
  onCommitFloating,
  onPick,
  onHover,
  onEditSlice,
  selectedTile = 1,
  viewport,
  settings,
  embedded = false,
  tileMode = "none",
}: CanvasViewProps) {
  const frameRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const onionRef = useRef<HTMLCanvasElement>(null);
  const tilesRef = useRef<HTMLCanvasElement>(null);
  const strokeRef = useRef<Stroke | null>(null);
  const dragRef = useRef<Drag | null>(null);
  /** Where the last freehand stroke ended, for Shift-click lines. */
  const lastPointRef = useRef<Point | null>(null);
  const [strokeVersion, setStrokeVersion] = useState(0);
  const [cursor, setCursor] = useState<Point | null>(null);
  const [dragging, setDragging] = useState<Drag["kind"] | null>(null);
  /** The lasso's loop while it is being drawn. */
  const [lasso, setLasso] = useState<Point[] | null>(null);
  /** The slice being marked out with the slice tool. */
  const [sliceDraft, setSliceDraft] = useState<{
    start: Point;
    end: Point;
  } | null>(null);
  /** Cells the tile tool is placing, as [column, row]. */
  const [placing, setPlacing] = useState<[number, number][]>([]);
  const activeTileset = tilesetOfLayer(sprite, target.layer);

  const { view, containerRef } = viewport;
  const { scale } = view;
  const shownFrame = playingFrame ?? target.frame;
  const targetKey = celKey(target);
  const { width, height } = sprite;
  const frameIndex = sprite.frames.findIndex(
    (frame) => frame.id === shownFrame,
  );
  const { onion, editor } = settings;
  const showOnion =
    onion.enabled &&
    playingFrame === null &&
    (onion.before > 0 || onion.after > 0);

  // biome-ignore lint/correctness/useExhaustiveDependencies: revision and strokeVersion stand for in-place pixel changes that React cannot see.
  useEffect(() => {
    const floatingCel =
      floating && celKey(floating.target) === targetKey
        ? sprite.cels.get(targetKey)
        : undefined;
    // Strokes not confirmed yet stay on the cel they were drawn on.
    const drawn = state.pending.reduce(
      (current, stroke) =>
        withOverlay(current, celKey(stroke.target), [stroke.pixels]),
      sprite,
    );
    const strokes = [
      strokeRef.current?.pixels ?? [],
      floating && floatingCel
        ? floatingWrites(floating, floatingCel.pixels, width, height)
        : [],
    ];
    drawFrame(
      canvasRef.current,
      withOverlay(drawn, targetKey, strokes),
      shownFrame,
    );
    drawTiles(tilesRef.current, canvasRef.current, tileMode);
  }, [
    tileMode,
    sprite,
    state.revision,
    state.pending,
    strokeVersion,
    targetKey,
    shownFrame,
    floating,
  ]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: revision stands for in-place pixel changes; onion lists its fields.
  useEffect(() => {
    const context = onionRef.current?.getContext("2d");
    if (!context) {
      return;
    }
    const image = context.createImageData(width, height);
    const onionImage = composeOnion(sprite, frameIndex, onion);
    if (onionImage) {
      image.data.set(onionImage);
    }
    context.putImageData(image, 0, 0);
  }, [
    sprite,
    state.revision,
    showOnion,
    frameIndex,
    width,
    height,
    onion.before,
    onion.after,
    onion.opacity,
    onion.tint,
  ]);

  // The wheel zooms around the cursor. React's wheel listener is passive, so it cannot stop
  // the page from scrolling; this one can.
  // The listener is attached once, so it reads the latest view functions and setting here.
  const wheelRef = useRef({ viewport, mode: editor.wheel, embedded });
  wheelRef.current = { viewport, mode: editor.wheel, embedded };
  /** Set by the first click on the canvas, after which the wheel is the canvas's. */
  const engagedRef = useRef(false);
  useEffect(() => {
    const container = containerRef.current;
    if (!container) {
      return;
    }
    let travelled = 0;
    const onWheel = (event: WheelEvent): void => {
      const { viewport: view, mode, embedded: inPage } = wheelRef.current;
      if (inPage && !engagedRef.current && !event.ctrlKey && !event.metaKey) {
        return;
      }
      event.preventDefault();
      // A pinch arrives as a wheel with Ctrl held, so it always zooms.
      if (mode === "pan" && !event.ctrlKey && !event.metaKey) {
        view.panBy(-event.deltaX, -event.deltaY);
        return;
      }
      travelled += event.deltaY;
      const step = event.ctrlKey ? PINCH_STEP : WHEEL_STEP;
      if (Math.abs(travelled) < step) {
        return;
      }
      const bounds = container.getBoundingClientRect();
      view.zoom(travelled < 0 ? 1 : -1, {
        x: event.clientX - bounds.left - bounds.width / 2,
        y: event.clientY - bounds.top - bounds.height / 2,
      });
      travelled = 0;
    };
    container.addEventListener("wheel", onWheel, { passive: false });
    return () => container.removeEventListener("wheel", onWheel);
  }, [containerRef]);

  /** The sprite pixel under the pointer; it can lie outside the sprite. */
  const pixelAt = (event: React.PointerEvent): Point => {
    const bounds = frameRef.current?.getBoundingClientRect();
    if (!bounds) {
      return { x: -1, y: -1 };
    }
    return {
      x: Math.floor((event.clientX - bounds.left) / scale),
      y: Math.floor((event.clientY - bounds.top) / scale),
    };
  };
  const wrapX = tileMode === "x" || tileMode === "both";
  const wrapY = tileMode === "y" || tileMode === "both";
  const wrap = (value: number, size: number): number =>
    ((value % size) + size) % size;
  /** In tile mode, a point on a repeated copy means the same pixel of the sprite. */
  const wrapPoint = (point: Point): Point => ({
    x: wrapX ? wrap(point.x, width) : point.x,
    y: wrapY ? wrap(point.y, height) : point.y,
  });
  /** On the canvas or, in tile mode, on one of the copies around it. */
  const insideArea = (point: Point): boolean =>
    (wrapX
      ? point.x >= -width && point.x < 2 * width
      : point.x >= 0 && point.x < width) &&
    (wrapY
      ? point.y >= -height && point.y < 2 * height
      : point.y >= 0 && point.y < height);
  const clampToCanvas = (point: Point): Point => ({
    x: wrapX ? point.x : Math.max(0, Math.min(width - 1, point.x)),
    y: wrapY ? point.y : Math.max(0, Math.min(height - 1, point.y)),
  });

  const colorAt = (point: Point): number =>
    visibleColorAt(sprite, shownFrame, point.y * width + point.x);

  const inSelection = (point: Point): boolean =>
    selection === null || isSelected(selection, point);

  /** The colour a stroke leaves at a pixel with the current ink and dither, or null for none. */
  const inkAt = (stroke: Stroke, point: Point): number | null => {
    if (stroke.tool === "eraser") {
      return 0;
    }
    if (brush.ink === "shade") {
      const current = stroke.base?.[point.y * width + point.x] ?? 0;
      return shadeColor(current, stroke.ramp, stroke.back);
    }
    if (ditherHit(brush.dither, point.x, point.y)) {
      return stroke.color;
    }
    return stroke.alt === 0 ? null : stroke.alt;
  };

  /** Works out a stroke's pixels from its path or shape, with the brush and mirrors applied. */
  const strokePixels = (stroke: Stroke): Pixel[] => {
    if (stroke.tool === "gradient") {
      const end = clampToCanvas(stroke.last);
      return stroke.region.map((point) => ({
        x: point.x,
        y: point.y,
        color: gradientColor(point.x, point.y, stroke.start, end, stroke.ramp),
      }));
    }
    let points: Point[];
    switch (stroke.tool) {
      case "line":
        points = linePoints(stroke.start, clampToCanvas(stroke.last));
        break;
      case "rect":
      case "ellipse": {
        const corner = stroke.square
          ? constrainSquare(stroke.start, stroke.last)
          : clampToCanvas(stroke.last);
        points = shapePoints(stroke.tool, stroke.start, corner, brush.filled);
        break;
      }
      default:
        points =
          brush.pixelPerfect && brush.size === 1
            ? pixelPerfect(stroke.path)
            : stroke.path;
    }
    const stamped = stampBrush(points, brushFootprint(brush.size, brush.shape));
    const mirrored = mirrorPoints(stamped, width, height, {
      x: brush.mirrorX,
      y: brush.mirrorY,
    });
    const pixels: Pixel[] = [];
    const placed = new Set<number>();
    for (const raw of mirrored) {
      const point = wrapPoint(raw);
      const key = point.y * width + point.x;
      if (
        insideCanvas(point, width, height) &&
        inSelection(point) &&
        !placed.has(key)
      ) {
        placed.add(key);
        const color = inkAt(stroke, point);
        if (color !== null) {
          pixels.push({ x: point.x, y: point.y, color });
        }
      }
    }
    return pixels;
  };

  /** The pixels a gradient starting at `at` fills on a cel. */
  const gradientRegion = (pixels: PixelData, at: Point): Point[] => {
    const region: Point[] = [];
    // Inside the selection it fills the selection; elsewhere the area of one colour.
    if (selection && isSelected(selection, at)) {
      const selected = selectionPixels(selection, width, height);
      for (let index = 0; index < selected.length; index++) {
        if (selected[index]) {
          region.push({ x: index % width, y: Math.floor(index / width) });
        }
      }
      return region;
    }
    floodFill(pixels, width, height, at, (x, y) => {
      if (inSelection({ x, y })) {
        region.push({ x, y });
      }
    });
    return region;
  };

  /** What the same stroke leaves on another cel: shading and gradients depend on what is there. */
  const strokeOnCel = (stroke: Stroke, pixels: PixelData): Pixel[] =>
    stroke.tool === "gradient"
      ? strokePixels({
          ...stroke,
          region: gradientRegion(pixels, stroke.start),
        })
      : brush.ink === "shade"
        ? strokePixels({ ...stroke, base: pixels })
        : stroke.pixels;

  const continueStroke = (to: Point, square: boolean): void => {
    const stroke = strokeRef.current;
    if (!stroke) {
      return;
    }
    if (stroke.tool === "pencil" || stroke.tool === "eraser") {
      extendPath(stroke.path, linePoints(stroke.last, to));
    }
    stroke.last = to;
    stroke.square = square;
    stroke.pixels = strokePixels(stroke);
    setStrokeVersion((version) => version + 1);
  };

  const endDrag = (): void => {
    const stroke = strokeRef.current;
    const drag = dragRef.current;
    strokeRef.current = null;
    dragRef.current = null;
    setDragging(null);
    if (drag?.kind === "tiles") {
      setPlacing([]);
      if (drag.cells.size > 0) {
        const cells = [...drag.cells.values()].map(([column, row]) => ({
          column,
          row,
          tile: tileId(drag.tile),
          ...tileFlips(drag.tile),
        }));
        client.submit(
          acrossCels(
            tileId(drag.tile) === 0 ? "Clear tiles" : "Place tiles",
            targets.length,
          ),
          targets.map((each) => ({
            type: "set_tiles" as const,
            target: each,
            cells,
          })),
        );
      }
      return;
    }
    if (drag?.kind === "slice") {
      setSliceDraft(null);
      const moved = drag.start.x !== drag.end.x || drag.start.y !== drag.end.y;
      // A click on a slice opens it; a drag marks out a new one.
      if (!moved) {
        const hit = [...sprite.slices].reverse().find((slice) =>
          containsPoint(
            {
              x: slice.x,
              y: slice.y,
              width: slice.width,
              height: slice.height,
            },
            drag.start,
          ),
        );
        if (hit) {
          onEditSlice(hit.name);
        }
        return;
      }
      const rect = rectBetween(drag.start, drag.end);
      const taken = new Set(sprite.slices.map((slice) => slice.name));
      let number = sprite.slices.length + 1;
      while (taken.has(`Slice ${number}`)) {
        number++;
      }
      client.submit("Add slice", [
        {
          type: "set_slice",
          name: `Slice ${number}`,
          x: rect.x,
          y: rect.y,
          width: rect.width,
          height: rect.height,
        },
      ]);
      return;
    }
    if (drag?.kind === "lasso") {
      setLasso(null);
      // A click without a loop clears the selection, as a click with the other tools does.
      const loop =
        drag.points.length > 2
          ? lassoSelection(drag.points, width, height)
          : null;
      onSelectionChange(
        loop ? drag.combine(drag.base, loop, width, height) : drag.base,
      );
    }
    if (stroke) {
      if (stroke.tool === "pencil" || stroke.tool === "eraser") {
        lastPointRef.current = stroke.last;
      }
      client.submitStrokes(strokeLabel(stroke.tool), [
        { target, pixels: stroke.pixels },
        ...editedCels(sprite, targets.slice(1)).map((cel) => ({
          target: cel.target,
          pixels: strokeOnCel(stroke, cel.pixels),
        })),
      ]);
      setStrokeVersion((version) => version + 1);
    }
  };

  const addTileCell = (drag: Drag, at: Point): void => {
    if (drag.kind !== "tiles" || !activeTileset) {
      return;
    }
    const column = Math.floor(at.x / activeTileset.tileWidth);
    const row = Math.floor(at.y / activeTileset.tileHeight);
    const key = `${column},${row}`;
    if (!drag.cells.has(key)) {
      drag.cells.set(key, [column, row]);
      setPlacing([...drag.cells.values()]);
    }
  };

  const startDrag = (event: React.PointerEvent, drag: Drag): void => {
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = drag;
    setDragging(drag.kind);
  };

  const onPointerDown = (event: React.PointerEvent): void => {
    engagedRef.current = true;
    if (event.button === 1 || tool === "hand" || panning) {
      startDrag(event, { kind: "pan", x: event.clientX, y: event.clientY });
      return;
    }
    const pointer = pixelAt(event);
    // Strokes keep the pointer's own path and wrap each pixel; everything else acts on
    // the sprite pixel under the pointer.
    const at = STROKE_TOOLS.includes(tool) ? pointer : wrapPoint(pointer);
    if (tool === "tile") {
      if (
        !activeTileset ||
        (event.button !== 0 && event.button !== 2) ||
        state.status !== "open" ||
        playingFrame !== null ||
        !insideArea(at)
      ) {
        return;
      }
      const tile = event.button === 2 ? 0 : selectedTile;
      const drag: Drag = {
        kind: "tiles",
        tile,
        last: pointer,
        cells: new Map(),
      };
      startDrag(event, drag);
      addTileCell(drag, at);
      return;
    }
    if (tool === "slice") {
      if (
        event.button !== 0 ||
        state.status !== "open" ||
        playingFrame !== null ||
        !insideArea(at)
      ) {
        return;
      }
      startDrag(event, { kind: "slice", start: at, end: at });
      setSliceDraft({ start: at, end: at });
      return;
    }
    const onGroup =
      sprite.layers.find((layer) => layer.id === target.layer)?.group === true;
    const editable =
      !onGroup &&
      state.status === "open" &&
      playingFrame === null &&
      (event.button === 0 || event.button === 2);
    const floatingBox = floating ? floatingBounds(floating) : null;
    const subtracting = event.shiftKey && event.altKey;
    if (
      editable &&
      isSelectTool(tool) &&
      event.button === 0 &&
      !subtracting &&
      floating &&
      floatingBox &&
      containsPoint(floatingBox, at)
    ) {
      // Floating pixels can hang off the canvas, and can still be picked up there.
      startDrag(event, {
        kind: "move",
        grab: at,
        origin: { x: floating.x, y: floating.y },
      });
      return;
    }
    if (!editable || !insideArea(at)) {
      if (isSelectTool(tool) && event.button === 0 && !event.shiftKey) {
        if (floating) {
          onCommitFloating();
        }
        onSelectionChange(null);
      }
      return;
    }
    const useSecondary = event.button === 2;
    const color = useSecondary ? secondary : primary;
    const drawing = tool === "pencil" || tool === "eraser";
    if (tool === "eyedropper" || (event.altKey && drawing)) {
      onPick(colorAt(wrapPoint(at)), useSecondary);
      startDrag(event, { kind: "pick", secondary: useSecondary });
      return;
    }
    const cel = sprite.cels.get(targetKey);
    const alt = useSecondary ? primary : secondary;
    if (isSelectTool(tool)) {
      if (useSecondary) {
        return;
      }
      if (
        !floating &&
        !event.shiftKey &&
        selection &&
        cel &&
        isSelected(selection, at)
      ) {
        // Dragging inside the selection lifts its pixels; with Alt the original stays put.
        onFloatingChange(
          liftFloating(
            [
              { target, pixels: cel.pixels },
              ...editedCels(sprite, targets.slice(1)),
            ],
            width,
            selection,
            event.altKey,
          ),
        );
        startDrag(event, {
          kind: "move",
          grab: at,
          origin: { x: selection.rect.x, y: selection.rect.y },
        });
        return;
      }
      if (floating) {
        onCommitFloating();
      }
      // Shift adds to the selection and Shift-Alt takes away from it; otherwise a click
      // clears it and a drag replaces it.
      const combine = subtracting ? subtractSelections : unionSelections;
      const base = event.shiftKey ? selection : null;
      if (!event.shiftKey) {
        onSelectionChange(null);
      }
      if (tool === "wand") {
        const picked = cel
          ? wandSelection(cel.pixels, width, height, at)
          : null;
        onSelectionChange(combine(base, picked, width, height));
        return;
      }
      if (tool === "lasso") {
        startDrag(event, { kind: "lasso", points: [at], base, combine });
        setLasso([at]);
        return;
      }
      startDrag(event, { kind: "select", start: at, base, combine });
      return;
    }
    switch (tool) {
      case "fill": {
        if ((selection || brush.dither !== "none") && cel) {
          // Dithered or clipped to the selection: worked out here and sent as pixels.
          client.submitStrokes(
            "Fill",
            editedCels(sprite, targets).map((filled) => {
              const pixels: Pixel[] = [];
              floodFill(filled.pixels, width, height, at, (x, y) => {
                if (!inSelection({ x, y })) {
                  return;
                }
                const paint = ditherHit(brush.dither, x, y) ? color : alt;
                if (paint !== 0 || ditherHit(brush.dither, x, y)) {
                  pixels.push({ x, y, color: paint });
                }
              });
              return { target: filled.target, pixels };
            }),
          );
          return;
        }
        client.submit(
          acrossCels("Fill", targets.length),
          targets.map((each) => ({
            type: "fill" as const,
            target: each,
            at,
            color,
          })),
        );
        return;
      }
      default: {
        const lineFrom =
          drawing && event.shiftKey ? lastPointRef.current : null;
        strokeRef.current = {
          tool,
          color: tool === "eraser" ? 0 : color,
          start: at,
          last: lineFrom ?? at,
          path: lineFrom ? [lineFrom] : [],
          square: event.shiftKey,
          alt,
          back: useSecondary,
          ramp:
            tool === "gradient"
              ? colorRamp(sprite, color, alt)
              : colorRamp(sprite, primary, secondary),
          base: cel?.pixels.slice() ?? null,
          region:
            tool === "gradient" && cel ? gradientRegion(cel.pixels, at) : [],
          pixels: [],
        };
        startDrag(event, { kind: "stroke" });
        continueStroke(at, event.shiftKey);
      }
    }
  };

  const onPointerMove = (event: React.PointerEvent): void => {
    const drag = dragRef.current;
    if (drag?.kind === "pan") {
      viewport.panBy(event.clientX - drag.x, event.clientY - drag.y);
      dragRef.current = { kind: "pan", x: event.clientX, y: event.clientY };
      return;
    }
    const pointer = pixelAt(event);
    const at =
      drag?.kind === "stroke" && STROKE_TOOLS.includes(tool)
        ? pointer
        : wrapPoint(pointer);
    const inside = insideArea(pointer);
    const shown = wrapPoint(pointer);
    setCursor(inside ? pointer : null);
    onHover(inside ? { ...shown, color: colorAt(shown) } : null);
    if (drag?.kind === "select") {
      const end = clampToCanvas(at);
      if (
        end.x !== drag.start.x ||
        end.y !== drag.start.y ||
        selection ||
        drag.base
      ) {
        const box = { rect: rectBetween(drag.start, end), mask: null };
        onSelectionChange(drag.combine(drag.base, box, width, height));
      }
    } else if (drag?.kind === "tiles") {
      // A fast drag skips pixels between two events; the cells between them count too.
      for (const point of linePoints(drag.last, pointer)) {
        if (insideArea(point)) {
          addTileCell(drag, wrapPoint(point));
        }
      }
      drag.last = pointer;
    } else if (drag?.kind === "slice") {
      const end = clampToCanvas(at);
      dragRef.current = { ...drag, end };
      setSliceDraft({ start: drag.start, end });
    } else if (drag?.kind === "lasso") {
      const point = clampToCanvas(at);
      const previous = drag.points[drag.points.length - 1];
      if (point.x !== previous.x || point.y !== previous.y) {
        drag.points.push(point);
        setLasso(drag.points.slice());
      }
    } else if (drag?.kind === "pick" && inside) {
      onPick(colorAt(at), drag.secondary);
    } else if (drag?.kind === "move" && floating) {
      const x = drag.origin.x + at.x - drag.grab.x;
      const y = drag.origin.y + at.y - drag.grab.y;
      if (x !== floating.x || y !== floating.y) {
        onFloatingChange({ ...floating, x, y });
      }
    } else if (drag?.kind === "stroke") {
      continueStroke(at, event.shiftKey);
    }
  };

  const grabbing = dragging === "pan" || dragging === "move";
  const grabbable = tool === "hand" || panning;
  const cursorClass = grabbing
    ? "grabbing"
    : grabbable
      ? "grab"
      : tool === "eyedropper"
        ? "pick"
        : "draw";
  const brushOffset = -Math.floor(brush.size / 2);
  const brushTool =
    tool === "pencil" ||
    tool === "eraser" ||
    tool === "line" ||
    tool === "rect" ||
    tool === "ellipse";
  const brushBox = brushTool ? brush.size : 1;
  const shownSelection: Selection | null = floating
    ? { rect: floatingBounds(floating), mask: floating.mask ?? null }
    : selection;
  const showCursorBox =
    cursor !== null &&
    !grabbable &&
    !isSelectTool(tool) &&
    tool !== "gradient" &&
    tool !== "eyedropper" &&
    tool !== "slice" &&
    tool !== "tile" &&
    playingFrame === null;
  const gridVisible = editor.showGrid && scale >= MIN_GRID_SCALE;
  const box = (rect: Rect) => ({
    left: rect.x * scale,
    top: rect.y * scale,
    width: rect.width * scale,
    height: rect.height * scale,
  });

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the drawing surface is pointer-driven; the keyboard reaches every tool through shortcuts.
    <div
      className={`canvas-area cursor-${cursorClass}`}
      ref={containerRef}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onPointerLeave={() => {
        setCursor(null);
        onHover(null);
      }}
      onContextMenu={(event) => event.preventDefault()}
    >
      <div
        ref={frameRef}
        className="canvas-frame"
        style={{
          width: width * scale,
          height: height * scale,
          transform: `translate(calc(-50% + ${view.panX}px), calc(-50% + ${view.panY}px))`,
          backgroundSize: `${scale * 2}px ${scale * 2}px`,
        }}
      >
        {tileMode !== "none" && (
          <canvas
            ref={tilesRef}
            className="canvas tile-copies"
            width={width * (tileMode === "y" ? 1 : 3)}
            height={height * (tileMode === "x" ? 1 : 3)}
            style={{
              left: tileMode === "y" ? 0 : -width * scale,
              top: tileMode === "x" ? 0 : -height * scale,
              width: width * scale * (tileMode === "y" ? 1 : 3),
              height: height * scale * (tileMode === "x" ? 1 : 3),
            }}
          />
        )}
        {showOnion && (
          <canvas
            ref={onionRef}
            className="canvas onion"
            width={width}
            height={height}
          />
        )}
        <canvas
          ref={canvasRef}
          className="canvas"
          width={width}
          height={height}
        />
        {gridVisible && (
          <div
            className="pixel-grid"
            style={
              {
                backgroundSize: `${scale}px ${scale}px`,
                "--grid-color": editor.gridColor,
              } as React.CSSProperties
            }
          />
        )}
        {showCursorBox && (
          <div
            className="cursor-box"
            style={box(
              brushBox > 1
                ? {
                    x: cursor.x + brushOffset,
                    y: cursor.y + brushOffset,
                    width: brushBox,
                    height: brushBox,
                  }
                : { x: cursor.x, y: cursor.y, width: 1, height: 1 },
            )}
          />
        )}
        {shownSelection && !shownSelection.mask && (
          <div
            className={floating ? "selection floating" : "selection"}
            style={box(shownSelection.rect)}
          />
        )}
        {(shownSelection?.mask || lasso) && (
          <svg
            className={
              floating ? "selection-outline floating" : "selection-outline"
            }
            viewBox={`0 0 ${width} ${height}`}
            width={width * scale}
            height={height * scale}
            aria-hidden="true"
          >
            {["under", "over"].map((layer) => (
              <g key={layer} className={layer}>
                {shownSelection?.mask && (
                  <path d={selectionOutline(shownSelection)} />
                )}
                {lasso && (
                  <polyline
                    points={lasso
                      .map((point) => `${point.x + 0.5},${point.y + 0.5}`)
                      .join(" ")}
                  />
                )}
              </g>
            ))}
          </svg>
        )}
        {activeTileset && playingFrame === null && (
          <TileGridOverlay
            tileset={activeTileset}
            width={width}
            height={height}
            scale={scale}
            placing={placing}
            active={tool === "tile"}
          />
        )}
        {(sprite.slices.length > 0 || sliceDraft) && (
          <SliceOverlay
            slices={sprite.slices}
            draft={sliceDraft && rectBetween(sliceDraft.start, sliceDraft.end)}
            width={width}
            height={height}
            scale={scale}
            active={tool === "slice"}
          />
        )}
        <AgentCursors change={state.remoteChange} scale={scale} />
      </div>
    </div>
  );
}
