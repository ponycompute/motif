import {
  type CelKey,
  celKey,
  flattenFrame,
  type Point,
  type Rect,
  type Sprite,
} from "@motif/core";
import type { Settings } from "@motif/session";
import { useEffect, useRef, useState } from "react";
import {
  containsPoint,
  type Floating,
  floatingBounds,
  floatingWrites,
  liftGrid,
} from "../selection/floating";
import type {
  DocumentClient,
  DocumentState,
  PendingStroke,
} from "../session/document-client";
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
import { insideCanvas, linePoints } from "../tools/shapes";
import { strokeLabel, type Tool } from "../tools/tools";
import { composeOnion } from "./onion";
import type { Viewport } from "./use-viewport";

export interface HoverInfo extends Point {
  /** The palette index showing at this pixel, across visible layers. */
  color: number;
}

interface CanvasViewProps {
  client: DocumentClient;
  state: DocumentState;
  sprite: Sprite;
  /** The cel edits go to. */
  target: { layer: string; frame: string };
  /** Set during playback: the frame to show instead, and the canvas takes no edits. */
  playingFrame: string | null;
  tool: Tool;
  /** Space is held: any drag moves the view. */
  panning: boolean;
  primary: number;
  secondary: number;
  selection: Rect | null;
  onSelectionChange(selection: Rect | null): void;
  brush: BrushOptions;
  /** Pixels lifted or pasted that hang over the canvas until they are placed. */
  floating: Floating | null;
  onFloatingChange(floating: Floating | null): void;
  /** Places the floating pixels as one edit. */
  onCommitFloating(): void;
  onPick(color: number, secondary: boolean): void;
  onHover(hover: HoverInfo | null): void;
  viewport: Viewport;
  settings: Settings;
  /** Embedded in another page: the wheel scrolls that page until the canvas is clicked. */
  embedded?: boolean;
}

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
  pixels: Pixel[];
}

type Drag =
  | { kind: "stroke" }
  | { kind: "select"; start: Point }
  | { kind: "move"; grab: Point; origin: Point }
  | { kind: "pan"; x: number; y: number }
  | { kind: "pick"; secondary: boolean };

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
    const { id, visible, opacity } = sprite.layers[layer];
    const color = sprite.cels.get(celKey({ layer: id, frame: frameId }))
      ?.pixels[index];
    if (visible && opacity > 0 && color) {
      return color;
    }
  }
  return 0;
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
  flattenFrame(sprite, frameId, image.data);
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
  viewport,
  settings,
  embedded = false,
}: CanvasViewProps) {
  const frameRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const onionRef = useRef<HTMLCanvasElement>(null);
  const strokeRef = useRef<Stroke | null>(null);
  const dragRef = useRef<Drag | null>(null);
  /** Where the last freehand stroke ended, for Shift-click lines. */
  const lastPointRef = useRef<Point | null>(null);
  const [strokeVersion, setStrokeVersion] = useState(0);
  const [cursor, setCursor] = useState<Point | null>(null);
  const [dragging, setDragging] = useState<Drag["kind"] | null>(null);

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
    const strokes = [
      ...state.pending.map((stroke) => stroke.pixels),
      strokeRef.current?.pixels ?? [],
      floating && floatingCel
        ? floatingWrites(floating, floatingCel.pixels, width, height)
        : [],
    ];
    drawFrame(
      canvasRef.current,
      withOverlay(sprite, targetKey, strokes),
      shownFrame,
    );
  }, [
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
  const clampToCanvas = (point: Point): Point => ({
    x: Math.max(0, Math.min(width - 1, point.x)),
    y: Math.max(0, Math.min(height - 1, point.y)),
  });

  const colorAt = (point: Point): number =>
    visibleColorAt(sprite, shownFrame, point.y * width + point.x);

  /** Works out a stroke's pixels from its path or shape, with the brush and mirrors applied. */
  const strokePixels = (stroke: Stroke): Pixel[] => {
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
    for (const point of mirrored) {
      if (insideCanvas(point, width, height)) {
        pixels.push({ x: point.x, y: point.y, color: stroke.color });
      }
    }
    return pixels;
  };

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
    strokeRef.current = null;
    dragRef.current = null;
    setDragging(null);
    if (stroke) {
      if (stroke.tool === "pencil" || stroke.tool === "eraser") {
        lastPointRef.current = stroke.last;
      }
      if (stroke.pixels.length > 0) {
        client.submitStroke(strokeLabel(stroke.tool), target, stroke.pixels);
      }
      setStrokeVersion((version) => version + 1);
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
    const at = pixelAt(event);
    const editable =
      state.status === "open" &&
      playingFrame === null &&
      (event.button === 0 || event.button === 2);
    const floatingBox = floating ? floatingBounds(floating) : null;
    if (
      editable &&
      tool === "select" &&
      event.button === 0 &&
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
    if (!editable || !insideCanvas(at, width, height)) {
      if (tool === "select" && event.button === 0) {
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
      onPick(colorAt(at), useSecondary);
      startDrag(event, { kind: "pick", secondary: useSecondary });
      return;
    }
    switch (tool) {
      case "fill":
        client.submit("Fill", [{ type: "fill", target, at, color }]);
        return;
      case "select": {
        if (useSecondary) {
          return;
        }
        const cel = sprite.cels.get(targetKey);
        if (!floating && selection && cel && containsPoint(selection, at)) {
          // Dragging inside the selection lifts its pixels; with Alt the original stays put.
          const copy = event.altKey;
          onFloatingChange({
            target,
            grid: liftGrid(cel.pixels, width, selection),
            x: selection.x,
            y: selection.y,
            source: copy ? null : selection,
            label: copy ? "Copy selection" : "Move selection",
          });
          startDrag(event, {
            kind: "move",
            grab: at,
            origin: { x: selection.x, y: selection.y },
          });
          return;
        }
        if (floating) {
          onCommitFloating();
        }
        // A click without a drag clears the selection; dragging replaces it.
        onSelectionChange(null);
        startDrag(event, { kind: "select", start: at });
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
    const at = pixelAt(event);
    const inside = insideCanvas(at, width, height);
    setCursor(inside ? at : null);
    onHover(inside ? { ...at, color: colorAt(at) } : null);
    if (drag?.kind === "select") {
      const end = clampToCanvas(at);
      if (end.x !== drag.start.x || end.y !== drag.start.y || selection) {
        onSelectionChange(rectBetween(drag.start, end));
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
  const shownSelection = floating ? floatingBounds(floating) : selection;
  const showCursorBox =
    cursor !== null &&
    !grabbable &&
    tool !== "select" &&
    tool !== "eyedropper" &&
    playingFrame === null;
  const gridVisible = editor.showGrid && scale >= MIN_GRID_SCALE;
  const flash = state.remoteChange;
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
        {shownSelection && (
          <div
            className={floating ? "selection floating" : "selection"}
            style={box(shownSelection)}
          />
        )}
        {flash && (
          <div
            key={flash.seq}
            className="remote-change"
            style={box(flash.rect)}
          >
            <span>{flash.actorName}</span>
          </div>
        )}
      </div>
    </div>
  );
}
