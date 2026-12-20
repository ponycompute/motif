import { MotifError } from "@motif/core";

/** Little-endian reader over a window of a byte array that fails clearly on truncated data. */
export class ByteReader {
  readonly #bytes: Uint8Array;
  readonly #view: DataView;
  readonly #end: number;
  #offset: number;

  constructor(bytes: Uint8Array, start: number, end: number) {
    if (start < 0 || end > bytes.length || start > end) {
      throw truncated();
    }
    this.#bytes = bytes;
    this.#view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    this.#offset = start;
    this.#end = end;
  }

  get offset(): number {
    return this.#offset;
  }

  get remaining(): number {
    return this.#end - this.#offset;
  }

  #take(length: number): number {
    if (length > this.remaining) {
      throw truncated();
    }
    const at = this.#offset;
    this.#offset += length;
    return at;
  }

  u8(): number {
    return this.#bytes[this.#take(1)];
  }

  u16(): number {
    return this.#view.getUint16(this.#take(2), true);
  }

  i16(): number {
    return this.#view.getInt16(this.#take(2), true);
  }

  i32(): number {
    return this.#view.getInt32(this.#take(4), true);
  }

  u32(): number {
    return this.#view.getUint32(this.#take(4), true);
  }

  skip(length: number): void {
    this.#take(length);
  }

  bytes(length: number): Uint8Array {
    const at = this.#take(length);
    return this.#bytes.subarray(at, at + length);
  }

  /** The rest of the window. */
  rest(): Uint8Array {
    return this.bytes(this.remaining);
  }

  string(): string {
    return new TextDecoder().decode(this.bytes(this.u16()));
  }
}

export function truncated(): MotifError {
  return new MotifError(
    "invalid_argument",
    "This Aseprite file is damaged or cut short, so it cannot be read.",
  );
}
