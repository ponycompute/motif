import { ByteBuffer } from "./byte-buffer";

const MAX_CODES = 4096;
const MAX_CODE_SIZE = 12;

/**
 * Compresses palette indices into GIF's LSB-first variable-width LZW code stream,
 * before it is split into sub-blocks. Every index must be below `1 << minCodeSize`.
 */
export function lzwEncode(
  indices: Uint8Array,
  minCodeSize: number,
): Uint8Array {
  const clearCode = 1 << minCodeSize;
  const endCode = clearCode + 1;
  // Indexed by (prefix code << minCodeSize) | next index; -1 marks an unused slot.
  const table = new Int16Array(MAX_CODES << minCodeSize).fill(-1);
  const output = new ByteBuffer();
  let codeSize = minCodeSize + 1;
  let nextCode = endCode + 1;
  let bitBuffer = 0;
  let bitCount = 0;

  const writeCode = (code: number): void => {
    bitBuffer |= code << bitCount;
    bitCount += codeSize;
    while (bitCount >= 8) {
      output.push(bitBuffer & 0xff);
      bitBuffer >>>= 8;
      bitCount -= 8;
    }
  };

  writeCode(clearCode);
  let prefix = indices[0];
  for (let index = 1; index < indices.length; index++) {
    const symbol = indices[index];
    const key = (prefix << minCodeSize) | symbol;
    const code = table[key];
    if (code !== -1) {
      prefix = code;
      continue;
    }
    writeCode(prefix);
    if (nextCode === MAX_CODES) {
      writeCode(clearCode);
      table.fill(-1);
      codeSize = minCodeSize + 1;
      nextCode = endCode + 1;
    } else {
      // The decoder adds each entry one code later than we do, so it widens its codes
      // exactly when our next free code reaches the current limit.
      if (nextCode === 1 << codeSize) {
        codeSize++;
      }
      table[key] = nextCode++;
    }
    prefix = symbol;
  }
  writeCode(prefix);
  // Reading that last code makes the decoder add one more entry, which can widen the end code.
  if (nextCode === 1 << codeSize && codeSize < MAX_CODE_SIZE) {
    codeSize++;
  }
  writeCode(endCode);
  if (bitCount > 0) {
    output.push(bitBuffer & 0xff);
  }
  return output.toBytes();
}
