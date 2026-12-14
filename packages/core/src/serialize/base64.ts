import { coreWasm, reserveRegions, trimScratch } from "../wasm/runtime";
import {
  base64ToBytesReference,
  bytesToBase64Reference,
} from "./base64-reference";

/** Below this size the TypeScript path is as quick as copying into the module. */
const WASM_MIN_BYTES = 1024;

const decoder = typeof TextDecoder === "function" ? new TextDecoder() : null;
const encoder = typeof TextEncoder === "function" ? new TextEncoder() : null;

/** Standard base64 with padding, as `btoa` writes it. Encoded in the Rust core when it can be. */
export function bytesToBase64(bytes: Uint8Array): string {
  const core = coreWasm();
  if (!core || !decoder || bytes.length < WASM_MIN_BYTES) {
    return bytesToBase64Reference(bytes);
  }
  const encodedLength = Math.ceil(bytes.length / 3) * 4;
  const [inputAt, outputAt] = reserveRegions(core, [
    bytes.length,
    encodedLength,
  ]);
  new Uint8Array(core.memory.buffer, inputAt, bytes.length).set(bytes);
  const written = core.base64_encode_bytes(inputAt, bytes.length, outputAt);
  // Base64 is ASCII, so decoding it as UTF-8 gives the same string as btoa.
  const text = decoder.decode(
    new Uint8Array(core.memory.buffer, outputAt, written),
  );
  trimScratch(core, bytes.length + encodedLength);
  return text;
}

/**
 * Decodes base64 as `atob` does. Canonical, padded input (all that Motif writes) is decoded in
 * the Rust core; anything else goes to `atob`, so its leniency and its errors stay the same.
 */
export function base64ToBytes(text: string): Uint8Array {
  const core = coreWasm();
  if (!core || !encoder || text.length < WASM_MIN_BYTES) {
    return base64ToBytesReference(text);
  }
  const decodedLength = Math.floor(text.length / 4) * 3;
  const [inputAt, outputAt] = reserveRegions(core, [
    text.length,
    decodedLength,
  ]);
  const { read, written } = encoder.encodeInto(
    text,
    new Uint8Array(core.memory.buffer, inputAt, text.length),
  );
  const count =
    read === text.length && written === text.length
      ? core.base64_decode_bytes(inputAt, text.length, outputAt)
      : -1;
  const bytes =
    count < 0
      ? null
      : new Uint8Array(core.memory.buffer, outputAt, count).slice();
  trimScratch(core, text.length + decodedLength);
  return bytes ?? base64ToBytesReference(text);
}
