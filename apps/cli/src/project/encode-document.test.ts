import { expect, test } from "bun:test";
import { createSprite, type Op, serializeSprite } from "@motif/core";
import { createSession, type Session } from "@motif/session";
import { encodeDocument } from "./encode-document";

const ME = { kind: "human", id: "human", name: "You" } as const;

function newSession(size = 16): Session {
  return createSession({
    sprite: createSprite({
      id: "s",
      name: 'Tricky "cels":{} é 🎨',
      width: size,
      height: size,
      palette: ["#000000", "#ff0000", "#00ff00"],
    }),
  });
}

/** What was saved before cels were cached, and what a released Motif reads. */
function expectSameAsPlainJson(session: Session): void {
  const sprite = session.getSprite();
  expect(Buffer.concat(encodeDocument(sprite)).toString("utf8")).toBe(
    JSON.stringify(serializeSprite(sprite)),
  );
}

test("the bytes are those of the plain JSON after every kind of edit and undo", () => {
  const session = newSession();
  const dot = (layer: string, frame: string, x: number, color = 1): Op => ({
    type: "set_pixels",
    target: { layer, frame },
    pixels: [{ x, y: 0, color }],
  });
  const steps: Op[][] = [
    [dot("L1", "F1", 0)],
    [{ type: "add_layer" }],
    [{ type: "add_frame", copyOf: "F1", linked: true }],
    [dot("L1", "F2", 1)],
    // Drawn on while linked and then unlinked in one edit: the partner changed too.
    [dot("L1", "F1", 2), { type: "unlink_cel", layer: "L1", frame: "F1" }],
    [dot("L1", "F1", 3)],
    [{ type: "set_palette_color", index: 1, color: "#123456" }],
    [{ type: "add_tileset", tileWidth: 8, tileHeight: 8 }],
    [{ type: "resize_canvas", width: 20, height: 12 }],
    [dot("L2", "F1", 4, 2)],
    [{ type: "set_color_mode", mode: "rgb" }],
    [dot("L1", "F2", 5, 0xff0000ff)],
  ];
  expectSameAsPlainJson(session);
  for (const ops of steps) {
    expect(session.submit(ME, { label: "Step", ops })).not.toBeNull();
    expectSameAsPlainJson(session);
  }
  let undone = 0;
  while (session.undo(ME)) {
    undone++;
    expectSameAsPlainJson(session);
  }
  expect(undone).toBe(steps.length);
  while (session.redo(ME)) {
    expectSameAsPlainJson(session);
  }
});

test("an edit that fails halfway is not left in the saved bytes", () => {
  const session = newSession();
  expectSameAsPlainJson(session);
  expect(() =>
    session.submit(ME, {
      label: "Fails",
      ops: [
        {
          type: "fill",
          target: { layer: "L1", frame: "F1" },
          at: { x: 0, y: 0 },
          color: 1,
        },
        { type: "remove_frame", frame: "missing" },
      ],
    }),
  ).toThrow();
  expectSameAsPlainJson(session);
});

test("only the edited cel is encoded again, and earlier pieces stay as they were", () => {
  const session = newSession(256);
  session.submit(ME, { label: "Frame", ops: [{ type: "add_frame" }] });
  const before = encodeDocument(session.getSprite());
  const textBefore = Buffer.concat(before).toString();
  session.submit(ME, {
    label: "Draw",
    ops: [
      {
        type: "set_pixels",
        target: { layer: "L1", frame: "F2" },
        pixels: [{ x: 3, y: 3, color: 2 }],
      },
    ],
  });
  const after = encodeDocument(session.getSprite());
  // Each 256x256 cel is a piece of its own, between the JSON around it.
  const large = (pieces: Uint8Array[]) =>
    pieces.filter((piece) => piece.length > 64 * 1024);
  expect(large(before)).toHaveLength(2);
  expect(large(after)[0]).toBe(large(before)[0]);
  expect(large(after)[1]).not.toBe(large(before)[1]);
  expect(Buffer.concat(before).toString()).toBe(textBefore);
});
