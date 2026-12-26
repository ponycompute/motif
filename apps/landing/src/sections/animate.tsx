import {
  applyOps,
  flattenFrame,
  playOrder,
  type Sprite,
  TAG_DIRECTIONS,
} from "@motif/core";
import { composeOnion } from "@motif/editor/onion";
import { Link } from "@motif/editor/pixel-icons";
import { useMemo, useRef } from "react";
import { hopSlime } from "../art/hop";
import { Picture } from "../art/picture";
import { idleSlime } from "../art/sprite";
import { DemoTag, Feature, FeatureGrid } from "../components/feature";
import { PictureCanvas } from "../components/picture-canvas";
import { PixelCanvas } from "../components/pixel-canvas";
import { TimelineBand } from "../components/timeline-band";
import { useTicks } from "../components/use-ticks";

function OnionSkin() {
  const ref = useRef<HTMLDivElement>(null);
  const sprite = useMemo(hopSlime, []);
  const index = useTicks(ref, 700, 2) % sprite.frames.length;
  const picture = useMemo(() => {
    const result = new Picture(32, 32);
    const onion = composeOnion(sprite, index, {
      before: 1,
      after: 1,
      opacity: 0.6,
      tint: true,
    });
    if (onion) {
      result.image(onion, 32, 32, 0, 0);
    }
    result.image(flattenFrame(sprite, sprite.frames[index].id), 32, 32, 0, 0);
    return result;
  }, [sprite, index]);
  return (
    <div ref={ref} className="grid size-full place-items-center">
      <PictureCanvas
        picture={picture}
        label="A hop, with the frames before and after showing through"
        className="checker size-[192px] border border-line"
      />
      <DemoTag>frame {index + 1}</DemoTag>
    </div>
  );
}

function Frames({
  sprite,
  current,
  size,
}: {
  sprite: Sprite;
  current: number;
  size: string;
}) {
  return (
    <div className="flex border-l border-t border-line">
      {sprite.frames.map((frame, index) => (
        <span
          key={frame.id}
          className={`border-b border-r border-line ${index === current ? "bg-solid" : "bg-surface"}`}
        >
          <PixelCanvas
            sprite={sprite}
            frameId={frame.id}
            label=""
            className={size}
          />
        </span>
      ))}
    </div>
  );
}

function Tags() {
  const ref = useRef<HTMLDivElement>(null);
  const sprite = useMemo(hopSlime, []);
  const tick = useTicks(ref, 130, 2);
  // Each direction plays for a while before the next.
  const direction =
    TAG_DIRECTIONS[Math.floor(tick / 30) % TAG_DIRECTIONS.length];
  const order = playOrder(0, sprite.frames.length - 1, direction);
  const current = order[tick % order.length];
  return (
    <div ref={ref} className="flex flex-col items-center">
      <PixelCanvas
        sprite={sprite}
        frameId={sprite.frames[current].id}
        label="A hopping slime"
        className="size-[128px]"
      />
      <div>
        <div className="label mb-1 flex justify-between border border-line bg-surface px-2 py-0.5">
          <span>hop</span>
          <span>{direction}</span>
        </div>
        <Frames sprite={sprite} current={current} size="block size-9" />
      </div>
    </div>
  );
}

/** One crown layer linked across four frames; drawing it once draws it on all of them. */
function crownSteps(): Sprite[] {
  const crown = [
    [12, 8],
    [12, 7],
    [12, 6],
    [13, 8],
    [14, 8],
    [14, 7],
    [15, 8],
    [15, 7],
    [15, 6],
    [16, 8],
    [16, 7],
    [16, 6],
    [17, 8],
    [17, 7],
    [18, 8],
    [19, 8],
    [19, 7],
    [19, 6],
  ];
  return Array.from({ length: 7 }, (_, step) => {
    const sprite = idleSlime();
    applyOps(sprite, [
      { type: "add_palette_colors", colors: ["#f0b541"] },
      { type: "add_layer", name: "Crown" },
      {
        type: "link_cels",
        layer: "L2",
        frames: sprite.frames.map((frame) => frame.id),
      },
    ]);
    const drawn = crown.slice(0, step * 3);
    if (drawn.length > 0) {
      applyOps(sprite, [
        {
          type: "set_pixels",
          target: { layer: "L2", frame: sprite.frames[0].id },
          pixels: drawn.map(([x, y]) => ({
            x,
            y,
            color: sprite.palette.colors.length - 1,
          })),
        },
      ]);
    }
    return sprite;
  });
}

function LinkedCels() {
  const ref = useRef<HTMLDivElement>(null);
  const steps = useMemo(crownSteps, []);
  const tick = useTicks(ref, 260, steps.length - 1) % (steps.length + 6);
  const sprite = steps[Math.min(tick, steps.length - 1)];
  return (
    <div ref={ref} className="w-full max-w-[300px] px-3">
      <div className="grid grid-cols-4 border-l border-t border-line">
        {sprite.frames.map((frame) => (
          <span
            key={frame.id}
            className="checker border-b border-r border-line"
          >
            <PixelCanvas
              sprite={sprite}
              frameId={frame.id}
              label=""
              className="block w-full"
            />
          </span>
        ))}
      </div>
      <div className="mt-3 flex items-center gap-2 border border-line bg-surface px-2.5 py-1.5 font-pixel text-[14px]">
        <Link size={12} /> Crown
        <span className="ml-auto text-faint">linked on 4 frames</span>
      </div>
    </div>
  );
}

export function Animate() {
  return (
    <section>
      <TimelineBand
        id="animate"
        tag="Animate"
        title="Bring it to life"
        aside="on a real timeline."
        color="var(--mark-green)"
      />
      <FeatureGrid>
        <Feature
          title="Onion skin"
          text="See the frames before and after, tinted red and blue, while you draw the one between."
        >
          <OnionSkin />
        </Feature>
        <Feature
          title="Tags that know their direction"
          text="Name a run of frames and loop it forward, in reverse or as a ping-pong, at any speed."
        >
          <Tags />
        </Feature>
        <Feature
          title="Linked cels"
          text="Share one drawing between frames. Draw the crown once and it is on all of them."
        >
          <LinkedCels />
        </Feature>
      </FeatureGrid>
    </section>
  );
}
