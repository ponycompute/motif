import { base64ToBytesReference } from "../serialize/base64-reference";
import { MOTIF_CORE_WASM } from "./motif-core-wasm.generated";

/**
 * The exports of packages/core/rust. Pointers are byte offsets into `memory`; see the Rust
 * sources for each function's contract.
 */
export interface CoreWasm {
  memory: WebAssembly.Memory;
  reserve(bytes: number): number;
  release(): void;
  flatten_layers(
    palette: number,
    paletteLength: number,
    opacities: number,
    pixels: number,
    layerCount: number,
    pixelCount: number,
    output: number,
  ): number;
  render_cel_rgba(
    palette: number,
    paletteLength: number,
    pixels: number,
    pixelCount: number,
    output: number,
  ): void;
  cel_is_empty(pixels: number, length: number): number;
  onion_blend_frame(
    source: number,
    output: number,
    pixelCount: number,
    weight: number,
    tinted: number,
    tintR: number,
    tintG: number,
    tintB: number,
    tintStrength: number,
  ): void;
  base64_encode_bytes(input: number, length: number, output: number): number;
  base64_decode_bytes(input: number, length: number, output: number): number;
}

let loaded: CoreWasm | null | undefined;
let enabled = true;

/** Scratch use above this is handed back after the call, so one huge document does not pin it. */
const KEEP_SCRATCH_BYTES = 32 * 1024 * 1024;

/**
 * The Rust core, or null where WebAssembly is unavailable; callers then run their TypeScript
 * reference, which gives the same results.
 */
export function coreWasm(): CoreWasm | null {
  if (!enabled) {
    return null;
  }
  if (loaded === undefined) {
    loaded = instantiate();
  }
  return loaded;
}

function instantiate(): CoreWasm | null {
  if (typeof WebAssembly !== "object") {
    return null;
  }
  let bytes: Uint8Array<ArrayBuffer>;
  try {
    bytes = base64ToBytesReference(MOTIF_CORE_WASM) as Uint8Array<ArrayBuffer>;
    const module = new WebAssembly.Module(bytes);
    return new WebAssembly.Instance(module, {}).exports as unknown as CoreWasm;
  } catch {
    // Some hosts refuse to compile on the calling thread, or lack SIMD. Try once more in the
    // background; until it lands (or if it never does) the TypeScript paths run.
    try {
      WebAssembly.instantiate(
        new Uint8Array(base64ToBytesReference(MOTIF_CORE_WASM)),
        {},
      ).then(
        (result) => {
          if (enabled && loaded === null) {
            loaded = result.instance.exports as unknown as CoreWasm;
          }
        },
        () => {},
      );
    } catch {
      // Nothing more to try.
    }
    return null;
  }
}

/** Tests and benchmarks switch the Rust core off to run, and compare with, the TypeScript one. */
export function setCoreWasmEnabled(value: boolean): void {
  enabled = value;
}

/**
 * Reserves one scratch block for regions of the given byte sizes and returns where each starts,
 * 8-byte aligned. Reserving can grow the module's memory, so read `core.memory.buffer` after.
 */
export function reserveRegions(
  core: CoreWasm,
  sizes: readonly number[],
): number[] {
  const starts: number[] = [];
  let total = 0;
  for (const size of sizes) {
    starts.push(total);
    total += Math.ceil(size / 8) * 8;
  }
  const base = core.reserve(total);
  return starts.map((start) => base + start);
}

/** Lets go of a scratch block that grew past what is worth keeping. */
export function trimScratch(core: CoreWasm, bytesUsed: number): void {
  if (bytesUsed > KEEP_SCRATCH_BYTES) {
    core.release();
  }
}
