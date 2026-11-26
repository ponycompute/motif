import {
  type CelKey,
  celKey,
  flattenFrame,
  type Rect,
  rasterLine,
  type Sprite,
} from "@motif/core";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type {
  DocumentClient,
  DocumentState,
  PendingStroke,
} from "../session/document-client";

interface CanvasViewProps {
  client: DocumentClient;
  state: DocumentState;
  sprite: Sprite;
  /** The cel strokes go to. */
  target: { layer: string; frame: string };
  /** Set during playback: the frame to show instead, and the canvas takes no input. */
  playingFrame: string | null;
  /** What a drag on the canvas does. */
  mode: "draw" | "select";
  selection: Rect | null;
  onSelectionChange(selection: Rect | null): void;
  /** Palette index the stroke paints with; 0 erases. */
  color: number;
  strokeLabel: string;
  onHover(position: { x: number; y: number } | null): void;
}

type Pixel = PendingStroke["pixels"][number];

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

function rectBetween(
  a: { x: number; y: number },
  b: { x: number; y: number },
): Rect {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return {
    x,
    y,
    width: Math.abs(a.x - b.x) + 1,
    height: Math.abs(a.y - b.y) + 1,
  };
}

export function CanvasView({
  client,
  state,
  sprite,
  target,
  playingFrame,
  mode,
  selection,
  onSelectionChange,
  color,
  strokeLabel,
  onHover,
}: CanvasViewProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const strokeRef = useRef<{
    pixels: Pixel[];
    seen: Set<number>;
    last: { x: number; y: number };
  } | null>(null);
  const selectStartRef = useRef<{ x: number; y: number } | null>(null);
  const [scale, setScale] = useState(8);
  const [strokeVersion, setStrokeVersion] = useState(0);

  const shownFrame = playingFrame ?? target.frame;
  const targetKey = celKey(target);
  const { width, height } = sprite;

  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container) {
      return;
    }
    const fit = (): void => {
      const available = Math.min(
        container.clientWidth / width,
        container.clientHeight / height,
      );
      setScale(Math.max(1, Math.floor(available * 0.9)));
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(container);
    return () => observer.disconnect();
  }, [width, height]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: revision and strokeVersion stand for in-place pixel changes that React cannot see.
  useEffect(() => {
    const context = canvasRef.current?.getContext("2d");
    if (!context) {
      return;
    }
    const strokes = [
      ...state.pending.map((stroke) => stroke.pixels),
      strokeRef.current?.pixels ?? [],
    ];
    const shown = withOverlay(sprite, targetKey, strokes);
    const image = context.createImageData(width, height);
    image.data.set(flattenFrame(shown, shownFrame));
    context.putImageData(image, 0, 0);
  }, [
    sprite,
    state.revision,
    state.pending,
    strokeVersion,
    width,
    height,
    targetKey,
    shownFrame,
  ]);

  const pixelAt = (event: React.PointerEvent): { x: number; y: number } => {
    const bounds = event.currentTarget.getBoundingClientRect();
    // The pointer is captured during a drag, so it can be outside the canvas.
    const clamp = (value: number, max: number): number =>
      Math.max(0, Math.min(max - 1, value));
    return {
      x: clamp(
        Math.floor(((event.clientX - bounds.left) / bounds.width) * width),
        width,
      ),
      y: clamp(
        Math.floor(((event.clientY - bounds.top) / bounds.height) * height),
        height,
      ),
    };
  };

  const extendStroke = (to: { x: number; y: number }): void => {
    const stroke = strokeRef.current;
    if (!stroke) {
      return;
    }
    rasterLine(stroke.last, to, (x, y) => {
      const index = y * width + x;
      if (
        x >= 0 &&
        y >= 0 &&
        x < width &&
        y < height &&
        !stroke.seen.has(index)
      ) {
        stroke.seen.add(index);
        stroke.pixels.push({ x, y, color });
      }
    });
    stroke.last = to;
    setStrokeVersion((version) => version + 1);
  };

  const finishStroke = (): void => {
    selectStartRef.current = null;
    const stroke = strokeRef.current;
    strokeRef.current = null;
    if (stroke) {
      client.submitStroke(strokeLabel, target, stroke.pixels);
      setStrokeVersion((version) => version + 1);
    }
  };

  const flash = state.remoteChange;
  return (
    <div className="canvas-area" ref={containerRef}>
      <div
        className="canvas-frame"
        style={{ width: width * scale, height: height * scale }}
      >
        <canvas
          ref={canvasRef}
          className="canvas"
          width={width}
          height={height}
          style={{ backgroundSize: `${scale}px ${scale}px` }}
          onPointerDown={(event) => {
            if (
              event.button !== 0 ||
              state.status !== "open" ||
              playingFrame !== null
            ) {
              return;
            }
            event.currentTarget.setPointerCapture(event.pointerId);
            const start = pixelAt(event);
            if (mode === "select") {
              selectStartRef.current = start;
              // A click without a drag clears the selection; dragging replaces it.
              onSelectionChange(null);
              return;
            }
            strokeRef.current = { pixels: [], seen: new Set(), last: start };
            extendStroke(start);
          }}
          onPointerMove={(event) => {
            const position = pixelAt(event);
            onHover(position);
            const selectStart = selectStartRef.current;
            if (selectStart) {
              const moved =
                position.x !== selectStart.x || position.y !== selectStart.y;
              if (moved || selection) {
                onSelectionChange(rectBetween(selectStart, position));
              }
              return;
            }
            extendStroke(position);
          }}
          onPointerUp={finishStroke}
          onPointerCancel={finishStroke}
          onPointerLeave={() => onHover(null)}
        />
        {selection && (
          <div
            className="selection"
            style={{
              left: selection.x * scale,
              top: selection.y * scale,
              width: selection.width * scale,
              height: selection.height * scale,
            }}
          />
        )}
        {flash && (
          <div
            key={flash.seq}
            className="remote-change"
            style={{
              left: flash.rect.x * scale,
              top: flash.rect.y * scale,
              width: flash.rect.width * scale,
              height: flash.rect.height * scale,
            }}
          >
            <span>{flash.actorName}</span>
          </div>
        )}
      </div>
    </div>
  );
}
