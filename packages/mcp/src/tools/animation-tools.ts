import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { encodePng } from "@motif/codecs";
import {
  analyzeFrame,
  bytesToBase64,
  COMPACT_ALPHABET,
  diffFrames,
  type FrameAnalysis,
  MotifError,
  type Point,
  type Sprite,
  textGridModeFor,
  unusedPaletteIndices,
} from "@motif/core";
import { renderContactSheet } from "@motif/snapshot";
import { z } from "zod";
import type { MotifMcpOptions } from "../server";
import { describeRect, respond, text } from "./shared";

const MAX_LISTED_PIXELS = 12;

const frameSelection = {
  tag: z
    .string()
    .optional()
    .describe('Only this tag\'s frames, such as "idle".'),
  frames: z
    .array(z.string())
    .min(1)
    .optional()
    .describe('Frame ids in the order to look at them, such as ["F1", "F2"].'),
};

/** Frames picked by tag or by id; every frame when neither is given. */
export function selectFrames(
  sprite: Sprite,
  tag: string | undefined,
  frames: string[] | undefined,
): string[] {
  if (tag !== undefined && frames !== undefined) {
    throw new MotifError("invalid_argument", "Give tag or frames, not both.");
  }
  if (frames) {
    for (const frame of frames) {
      if (!sprite.frames.some((candidate) => candidate.id === frame)) {
        throw new MotifError(
          "frame_not_found",
          `No frame "${frame}". Frames: ${sprite.frames.map((candidate) => candidate.id).join(", ")}.`,
        );
      }
    }
    return frames;
  }
  if (tag === undefined) {
    return sprite.frames.map((frame) => frame.id);
  }
  const found = sprite.tags.find((candidate) => candidate.name === tag);
  if (!found) {
    throw new MotifError(
      "invalid_argument",
      `No tag "${tag}". Tags: ${sprite.tags.map((candidate) => candidate.name).join(", ") || "none"}.`,
    );
  }
  const from = sprite.frames.findIndex((frame) => frame.id === found.fromFrame);
  const to = sprite.frames.findIndex((frame) => frame.id === found.toFrame);
  return sprite.frames.slice(from, to + 1).map((frame) => frame.id);
}

function listPoints(points: Point[]): string {
  const shown = points
    .slice(0, MAX_LISTED_PIXELS)
    .map((point) => `(${point.x},${point.y})`)
    .join(" ");
  return points.length > MAX_LISTED_PIXELS
    ? `${shown} and ${points.length - MAX_LISTED_PIXELS} more`
    : shown;
}

function colorName(
  sprite: Sprite,
  index: number,
  color: string | undefined,
): string {
  if (color !== undefined) {
    return color;
  }
  const character =
    textGridModeFor(sprite.palette.colors.length) === "compact"
      ? ` "${COMPACT_ALPHABET[index]}"`
      : "";
  return `${index}${character} ${sprite.palette.colors[index]}`;
}

function describeFrame(sprite: Sprite, analysis: FrameAnalysis): string[] {
  const lines = [
    `${analysis.frame}: ${analysis.bounds ? `content in ${describeRect(analysis.bounds)}` : "empty"}, ${analysis.opaquePixels} opaque px, ${analysis.colors.length} colours`,
  ];
  if (analysis.colors.length > 0) {
    lines.push(
      `  colours by use: ${analysis.colors.map((entry) => `${colorName(sprite, entry.index, entry.color)} ×${entry.count}`).join(", ")}`,
    );
  }
  if (analysis.isolatedPixels.length > 0) {
    lines.push(
      `  stray pixels (nothing around them): ${listPoints(analysis.isolatedPixels)}`,
    );
  }
  if (analysis.lonePixels.length > 0) {
    lines.push(
      `  pixels unlike all their neighbours (noise, or deliberate highlights): ${listPoints(analysis.lonePixels)}`,
    );
  }
  return lines;
}

export function registerAnimationTools(
  server: McpServer,
  options: MotifMcpOptions,
): void {
  const { session } = options;

  server.registerTool(
    "contact_sheet",
    {
      title: "Contact sheet",
      description:
        "Renders several frames side by side in one image, each labelled with its frame id, with what changed since the previous frame outlined in cyan (the first frame is compared with the last, as the loop plays). Use it to check an animation: whether the motion reads, and whether anything jumps, flickers or vanishes.",
      inputSchema: {
        ...frameSelection,
        columns: z
          .number()
          .int()
          .min(1)
          .optional()
          .describe("Frames per row. Defaults to a near-square layout."),
        showChanges: z
          .boolean()
          .optional()
          .describe(
            "Outline pixels that differ from the previous frame. Defaults to true; pass false to judge the art itself.",
          ),
      },
      annotations: { readOnlyHint: true },
    },
    ({ tag, frames, columns, showChanges }) =>
      respond(() => {
        const sprite = session.getSprite();
        const selected = selectFrames(sprite, tag, frames);
        const sheet = renderContactSheet(sprite, {
          frames: selected,
          columns,
          showChanges: showChanges ?? true,
        });
        const durations = new Map(
          sprite.frames.map((frame) => [frame.id, frame.durationMs]),
        );
        const order = selected
          .map((frame) => `${frame} (${durations.get(frame)} ms)`)
          .join(", ");
        return {
          content: [
            {
              type: "image",
              data: bytesToBase64(
                encodePng(sheet.rgba, sheet.width, sheet.height),
              ),
              mimeType: "image/png",
            },
            {
              type: "text",
              text: `${selected.length} frames, left to right then top to bottom, ${sheet.columns} per row, ${sheet.scale} screen px per sprite pixel: ${order}.${showChanges === false ? "" : " Cyan outlines mark pixels that changed since the previous frame."} Checkerboard is transparent.`,
            },
          ],
        };
      }),
  );

  server.registerTool(
    "analyze",
    {
      title: "Analyze",
      description:
        "Measures frames instead of looking at them: where the content is, which colours are used how much, stray or noisy pixels, how much changes from frame to frame (including the loop back to the start), frames that are identical, and palette colours nothing uses. Use it to catch problems a screenshot hides, such as a one-pixel speck or a character drifting between frames.",
      inputSchema: frameSelection,
      annotations: { readOnlyHint: true },
    },
    ({ tag, frames }) =>
      respond(() => {
        const sprite = session.getSprite();
        const selected = selectFrames(sprite, tag, frames);
        const analyses = selected.map((frame) => analyzeFrame(sprite, frame));
        const lines = [
          `Sprite "${sprite.name}" ${sprite.width}x${sprite.height}, ${selected.length} frame${selected.length === 1 ? "" : "s"}. Colours are the topmost visible layer's palette index at each pixel.`,
          "",
          ...analyses.flatMap((analysis) => describeFrame(sprite, analysis)),
        ];

        if (selected.length > 1) {
          lines.push("", "Changes between frames:");
          const pairs = selected.map(
            (frame, index) =>
              [frame, selected[(index + 1) % selected.length]] as const,
          );
          for (const [from, to] of pairs) {
            const diff = diffFrames(sprite, from, to);
            const loop = to === selected[0] ? " (loop back to start)" : "";
            lines.push(
              diff.bounds
                ? `  ${from} → ${to}${loop}: ${diff.changedPixels} px in ${describeRect(diff.bounds)}`
                : `  ${from} → ${to}${loop}: identical`,
            );
          }
          const bottoms = new Set(
            analyses.flatMap((analysis) =>
              analysis.bounds
                ? [analysis.bounds.y + analysis.bounds.height - 1]
                : [],
            ),
          );
          if (bottoms.size > 1) {
            lines.push(
              `  The lowest opaque row differs between frames (${[...bottoms].join(", ")}): fine for a jump or bob, but a character meant to stand still is sliding.`,
            );
          }
        }

        // In rgb and grayscale the palette is only swatches, which no pixel refers to.
        if (sprite.colorMode === "indexed") {
          const unused = unusedPaletteIndices(sprite);
          lines.push(
            "",
            unused.length > 0
              ? `Palette indices no cel uses: ${unused.join(", ")}.`
              : "Every palette colour is used.",
          );
        }
        return text(lines.join("\n"));
      }),
  );
}
