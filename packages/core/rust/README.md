# motif-core-wasm

Rust versions of the hottest pixel loops in `@motif/core`, compiled to WebAssembly:

- `flattenFrame` (layer compositing)
- `composeFaintFrames` (onion skin)
- `celToRgba` / `isCelEmpty` (timeline thumbnails)
- `bytesToBase64` / `base64ToBytes` (autosave and `.motif` files)

The compiled module is checked in as base64 in
`src/wasm/motif-core-wasm.generated.ts`, so Bun, Vite, the Electron main bundle and the CLI
load it without a Rust toolchain and without copying assets. Every function keeps a
TypeScript reference implementation; results are bit-for-bit identical, and the reference
runs whenever WebAssembly is unavailable or the input is one the reference would reject.

## Changing the Rust code

```sh
rustup target add wasm32-unknown-unknown
bun run test:rust     # cargo tests for the kernels
bun run build:wasm    # rebuilds src/wasm/motif-core-wasm.generated.ts
bun test packages/core
```

`wasm.test.ts` fails when the Rust sources change without a rebuild (it compares a hash of
the sources with the one stored in the generated file). The build is reproducible: the same
sources give the same bytes.

## Benchmarks

```sh
bun run bench:core
# or under V8, the engine Electron uses:
bun build packages/core/bench/core-paths.bench.ts --target node --outfile /tmp/bench.mjs && node /tmp/bench.mjs
```
