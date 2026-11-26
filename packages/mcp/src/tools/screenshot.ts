import type { ImageContent } from "@modelcontextprotocol/sdk/types.js";
import { encodePng } from "@motif/codecs";
import { bytesToBase64, type Sprite } from "@motif/core";
import { renderSnapshot, type SnapshotOptions } from "@motif/snapshot";
import { describeRect } from "./shared";

/** Renders a snapshot as MCP image content plus a caption saying how to read it. */
export function screenshotContent(
  sprite: Sprite,
  options: SnapshotOptions,
): { image: ImageContent; caption: string } {
  const snapshot = renderSnapshot(sprite, options);
  const png = encodePng(snapshot.rgba, snapshot.width, snapshot.height);
  const labels =
    snapshot.labelStep === 0
      ? ""
      : snapshot.labelStep === 1
        ? " Margin numbers are x (top) and y (left) of each column and row."
        : ` Margin numbers mark every ${snapshot.labelStep}th column (x, top) and row (y, left); each number sits at the start of its column or row.`;
  return {
    image: { type: "image", data: bytesToBase64(png), mimeType: "image/png" },
    caption: `Frame ${options.frame}, ${describeRect(snapshot.rect)}, ${snapshot.scale} screen px per sprite pixel. Checkerboard is transparent.${labels}`,
  };
}
