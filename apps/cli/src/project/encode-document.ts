import {
  type PixelData,
  pixelsToBase64,
  pixelVersion,
  type Sprite,
  serializeSpriteWith,
} from "@motif/core";

/** Pieces smaller than this are joined, so that small cels do not each take a disk write. */
const JOIN_BELOW_BYTES = 64 * 1024;

const encodedCels = new WeakMap<
  PixelData,
  { version: number; bytes: Uint8Array }
>();

/** A cel's pixels as a JSON string, encoded again only once they change. */
function encodeCel(pixels: PixelData): Uint8Array {
  const version = pixelVersion(pixels);
  const known = encodedCels.get(pixels);
  if (known?.version === version) {
    return known.bytes;
  }
  const bytes = Buffer.from(`"${pixelsToBase64(pixels)}"`, "latin1");
  encodedCels.set(pixels, { version, bytes });
  return bytes;
}

/**
 * The bytes of `JSON.stringify(serializeSprite(sprite))`, in pieces to write one after the
 * other. Autosave runs this after every edit, on the thread that answers the editor, so cels
 * that stayed the same keep the bytes they were given last time. The pieces are never written
 * to again: edits made while they are being saved do not show up in them.
 */
export function encodeDocument(sprite: Sprite): Uint8Array[] {
  const pieces: Uint8Array[] = [];
  let small: Uint8Array[] = [];
  const joinSmall = (): void => {
    if (small.length > 0) {
      pieces.push(Buffer.concat(small));
      small = [];
    }
  };
  const add = (piece: Uint8Array): void => {
    if (piece.length < JOIN_BELOW_BYTES) {
      small.push(piece);
    } else {
      joinSmall();
      pieces.push(piece);
    }
  };

  let separator = "{";
  for (const [name, value] of Object.entries(
    serializeSpriteWith(sprite, encodeCel),
  )) {
    add(Buffer.from(`${separator}${JSON.stringify(name)}:`));
    separator = ",";
    if (name !== "cels") {
      add(Buffer.from(JSON.stringify(value)));
      continue;
    }
    let celSeparator = "{";
    for (const [key, bytes] of Object.entries(value as object)) {
      add(Buffer.from(`${celSeparator}${JSON.stringify(key)}:`));
      add(bytes);
      celSeparator = ",";
    }
    add(Buffer.from(celSeparator === "{" ? "{}" : "}"));
  }
  add(Buffer.from("}"));
  joinSmall();
  return pieces;
}
