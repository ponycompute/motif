/** An append-only byte array that grows as needed. */
export class ByteBuffer {
  private bytes = new Uint8Array(4096);
  private size = 0;

  get length(): number {
    return this.size;
  }

  push(byte: number): void {
    if (this.size === this.bytes.length) {
      this.reserve(1);
    }
    this.bytes[this.size++] = byte;
  }

  pushAll(values: ArrayLike<number>): void {
    this.reserve(values.length);
    this.bytes.set(values, this.size);
    this.size += values.length;
  }

  /** Appends a little-endian 16-bit integer. */
  pushUint16(value: number): void {
    this.push(value & 0xff);
    this.push(value >>> 8);
  }

  toBytes(): Uint8Array {
    return this.bytes.slice(0, this.size);
  }

  private reserve(extra: number): void {
    const needed = this.size + extra;
    if (needed <= this.bytes.length) {
      return;
    }
    let capacity = this.bytes.length * 2;
    while (capacity < needed) {
      capacity *= 2;
    }
    const grown = new Uint8Array(capacity);
    grown.set(this.bytes.subarray(0, this.size));
    this.bytes = grown;
  }
}
