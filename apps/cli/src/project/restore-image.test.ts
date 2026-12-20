import { expect, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  decodeAseprite,
  decodeGif,
  decodePng,
  encodeGif,
  encodePng,
} from "@motif/codecs";
import { createProjectFiles } from "./project-files";
import {
  describeRestore,
  LOW_CONFIDENCE_EXIT,
  parseSize,
  restoreImage,
} from "./restore-image";

async function withProject(body: (directory: string) => Promise<void>) {
  const directory = await mkdtemp(path.join(tmpdir(), "motif-restore-"));
  try {
    await body(directory);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

/** 6x4 art of two colours in a checker of 2x2 blocks, drawn at 10 screen pixels a pixel. */
function blownUp(): Uint8Array {
  const width = 60;
  const height = 40;
  const rgba = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const dark = (Math.floor(x / 10) + Math.floor(y / 10)) % 2 === 0;
      const noise = ((x * 7 + y * 13) % 9) - 4;
      rgba.set(
        dark
          ? [40 + noise, 40 + noise, 80 + noise, 255]
          : [230 + noise, 200 + noise, 90 + noise, 255],
        (y * width + x) * 4,
      );
    }
  }
  return encodePng(rgba, width, height);
}

test("writes the restored art as a one-to-one PNG", () =>
  withProject(async (directory) => {
    await writeFile(path.join(directory, "generated.png"), blownUp());
    const { report, exitCode } = await restoreImage(
      { input: "generated.png", output: "art.png", options: {} },
      {
        workingDirectory: directory,
        files: createProjectFiles(directory),
        daemonRunning: false,
      },
    );
    expect(exitCode).toBe(0);
    expect(report).toMatchObject({
      sourceWidth: 60,
      sourceHeight: 40,
      width: 6,
      height: 4,
      colors: 2,
      output: "art.png",
    });
    expect(report.pixelSize).toBeCloseTo(10, 0);
    const written = decodePng(
      new Uint8Array(await readFile(path.join(directory, "art.png"))),
    );
    expect([written.width, written.height]).toEqual([6, 4]);
    // The top-left pixel is dark, its right neighbour light.
    expect(written.rgba[2]).toBeGreaterThan(written.rgba[0]);
    expect(written.rgba[4]).toBeGreaterThan(200);
    expect(describeRestore(report)[0]).toBe(
      "Restored generated.png: 60x40 screen pixels became 6x4 art pixels, 10.0 screen pixels each (confidence " +
        `${report.confidence.toFixed(2)}), 2 colours. Wrote art.png.`,
    );
  }));

test("writes an .aseprite file, or the project's document", () =>
  withProject(async (directory) => {
    await writeFile(path.join(directory, "generated.png"), blownUp());
    const files = createProjectFiles(directory);
    const context = {
      workingDirectory: directory,
      files,
      daemonRunning: false,
    };
    await restoreImage(
      {
        input: "generated.png",
        output: "art.aseprite",
        options: { targetWidth: 6, targetHeight: 4 },
      },
      context,
    );
    const aseprite = decodeAseprite(
      new Uint8Array(await readFile(path.join(directory, "art.aseprite"))),
      { id: "a", name: "art" },
    );
    expect([aseprite.sprite.width, aseprite.sprite.height]).toEqual([6, 4]);

    const { report } = await restoreImage(
      { input: "generated.png", options: {} },
      context,
    );
    expect(report.output).toBe("document");
    const document = (await files.loadWorkspace()).documents.at(-1)?.document;
    expect(document).not.toBeNull();
    expect([document?.width, document?.height]).toEqual([6, 4]);
  }));

test("leaves a running daemon's document alone", () =>
  withProject(async (directory) => {
    await writeFile(path.join(directory, "generated.png"), blownUp());
    await expect(
      restoreImage(
        { input: "generated.png", options: {} },
        {
          workingDirectory: directory,
          files: createProjectFiles(directory),
          daemonRunning: true,
        },
      ),
    ).rejects.toThrow(/Give an output file/);
  }));

test("flags a faint grid with its own exit code", () =>
  withProject(async (directory) => {
    // Every screen pixel its own colour: forced to a size, the grid has nothing to stand on.
    const width = 40;
    const rgba = new Uint8Array(width * width * 4);
    for (let pixel = 0; pixel < width * width; pixel++) {
      const value = (pixel * 97) % 251;
      rgba.set([value, 255 - value, (value * 3) % 256, 255], pixel * 4);
    }
    await writeFile(
      path.join(directory, "noise.png"),
      encodePng(rgba, width, width),
    );
    const { exitCode, report } = await restoreImage(
      {
        input: "noise.png",
        output: "out.png",
        options: { targetWidth: 4, targetHeight: 4 },
      },
      {
        workingDirectory: directory,
        files: createProjectFiles(directory),
        daemonRunning: false,
      },
    );
    expect(exitCode).toBe(LOW_CONFIDENCE_EXIT);
    expect(report.warnings.join(" ")).toContain("pixel grid was faint");
  }));

test("refuses inputs and outputs it cannot handle", () =>
  withProject(async (directory) => {
    const context = {
      workingDirectory: directory,
      files: createProjectFiles(directory),
      daemonRunning: false,
    };
    await expect(
      restoreImage({ input: "art.bmp", options: {} }, context),
    ).rejects.toThrow(/reads a \.png or \.gif/);
    await expect(
      restoreImage(
        { input: "art.png", output: "art.jpg", options: {} },
        context,
      ),
    ).rejects.toThrow(/writes a \.png, \.gif, \.aseprite or \.ase/);
    expect(parseSize("64x48")).toEqual({ width: 64, height: 48 });
    expect(() => parseSize("64")).toThrow(/--size/);
  }));

test("restores a sheet's frames and writes them back as a sheet", () =>
  withProject(async (directory) => {
    await writeFile(path.join(directory, "generated.png"), blownUp());
    const { report } = await restoreImage(
      {
        input: "generated.png",
        output: "frames.png",
        options: {},
        sheet: { frameWidth: 30, frameHeight: 40 },
      },
      {
        workingDirectory: directory,
        files: createProjectFiles(directory),
        daemonRunning: false,
      },
    );
    expect(report).toMatchObject({ frames: 2, width: 3, height: 4 });
    const written = decodePng(
      new Uint8Array(await readFile(path.join(directory, "frames.png"))),
    );
    expect([written.width, written.height]).toEqual([6, 4]);
    expect(describeRestore(report)[0]).toContain(
      "became 2 frames of 3x4 art pixels",
    );
  }));

test("restores a GIF's frames and writes them back as a GIF", () =>
  withProject(async (directory) => {
    const picture = decodePng(blownUp());
    const shifted = new Uint8ClampedArray(picture.rgba);
    // The second frame swaps the two colours.
    for (let offset = 0; offset < shifted.length; offset += 4) {
      const dark = picture.rgba[offset] < 128;
      shifted.set(dark ? [230, 200, 90, 255] : [40, 40, 80, 255], offset);
    }
    const gif = encodeGif(
      [
        { rgba: new Uint8ClampedArray(picture.rgba), durationMs: 80 },
        { rgba: shifted, durationMs: 120 },
      ],
      picture.width,
      picture.height,
    );
    await writeFile(path.join(directory, "walk.gif"), gif);
    const { report } = await restoreImage(
      { input: "walk.gif", output: "walk-art.gif", options: {} },
      {
        workingDirectory: directory,
        files: createProjectFiles(directory),
        daemonRunning: false,
      },
    );
    expect(report).toMatchObject({ frames: 2, width: 6, height: 4 });
    const written = decodeGif(
      new Uint8Array(await readFile(path.join(directory, "walk-art.gif"))),
    );
    expect([written.width, written.height]).toEqual([6, 4]);
    expect(written.frames.map((frame) => frame.durationMs)).toEqual([80, 120]);
  }));
