import { flattenFrame, type Sprite } from "@motif/core";
import { useEffect, useRef, useState } from "react";
import { IconButton } from "../ui/icon-button";
import { Pause, Play } from "../ui/pixel-icons";

interface PreviewPanelProps {
  sprite: Sprite;
  /** Bumped when pixels change in place. */
  revision: number;
}

const ALL_FRAMES = "";

/** The room inside the preview box, in CSS pixels. */
const STAGE = { width: 240, height: 144 };

/** The frames to loop: those of the chosen tag, or all of them. */
function framesToPlay(sprite: Sprite, tagName: string): Sprite["frames"] {
  const tag = sprite.tags.find((each) => each.name === tagName);
  if (!tag) {
    return sprite.frames;
  }
  const from = sprite.frames.findIndex((frame) => frame.id === tag.fromFrame);
  const to = sprite.frames.findIndex((frame) => frame.id === tag.toFrame);
  return from >= 0 && to >= from
    ? sprite.frames.slice(from, to + 1)
    : sprite.frames;
}

/** The animation at its own pace, as it will look in the game, while you edit one frame. */
export function PreviewPanel({ sprite, revision }: PreviewPanelProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [playing, setPlaying] = useState(true);
  const [tagName, setTagName] = useState(ALL_FRAMES);
  const [position, setPosition] = useState(0);
  const frames = framesToPlay(sprite, tagName);
  // A whole-number scale keeps every pixel the same size; tiny boxes shrink below 1.
  const fit = Math.min(
    STAGE.width / sprite.width,
    STAGE.height / sprite.height,
  );
  const previewScale = fit >= 1 ? Math.floor(fit) : fit;
  const frame = frames[position % frames.length] ?? sprite.frames[0];

  useEffect(() => {
    if (!playing || frames.length < 2 || !frame) {
      return;
    }
    const timer = setTimeout(
      () => setPosition((value) => (value + 1) % frames.length),
      frame.durationMs,
    );
    return () => clearTimeout(timer);
  }, [playing, frames.length, frame]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: revision stands for in-place pixel changes.
  useEffect(() => {
    const context = canvasRef.current?.getContext("2d");
    if (!context || !frame) {
      return;
    }
    const image = context.createImageData(sprite.width, sprite.height);
    flattenFrame(sprite, frame.id, image.data);
    context.putImageData(image, 0, 0);
  }, [sprite, revision, frame]);

  return (
    <section className="panel preview">
      <header className="panel-header">
        <h2>Preview</h2>
        <span className="group">
          {sprite.tags.length > 0 && (
            <select
              aria-label="Frames to preview"
              value={tagName}
              onChange={(event) => {
                setTagName(event.target.value);
                setPosition(0);
              }}
            >
              <option value={ALL_FRAMES}>All frames</option>
              {sprite.tags.map((tag) => (
                <option key={tag.name} value={tag.name}>
                  {tag.name}
                </option>
              ))}
            </select>
          )}
          <IconButton
            icon={playing ? Pause : Play}
            label={playing ? "Pause preview" : "Play preview"}
            size={14}
            className="compact"
            disabled={frames.length < 2}
            onClick={() => setPlaying((value) => !value)}
          />
        </span>
      </header>
      <div className="preview-stage">
        <canvas
          ref={canvasRef}
          width={sprite.width}
          height={sprite.height}
          style={{
            width: sprite.width * previewScale,
            height: sprite.height * previewScale,
          }}
        />
      </div>
    </section>
  );
}
