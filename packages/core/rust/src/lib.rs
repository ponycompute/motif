//! The hot pixel paths of `@motif/core`, compiled to WebAssembly.
//!
//! Every function here reproduces its TypeScript reference bit for bit: the same IEEE-754
//! double arithmetic in the same order, and the same rounding as a `Uint8ClampedArray` store
//! (clamp to 0..=255, round half to even, NaN to 0). Where the reference would throw (a pixel
//! that names a palette index the palette does not have, base64 that only `atob`'s forgiving
//! rules accept), these functions report it and the TypeScript side runs the reference instead,
//! so every error and edge case stays exactly as it was.
//!
//! The pure functions take slices and are tested natively with `cargo test`. The `extern "C"`
//! functions at the bottom are the WebAssembly exports: they turn pointers into the module's
//! own memory into slices. TypeScript copies inputs into a scratch buffer (`reserve`), calls one
//! export, and copies the result out.

#![deny(unsafe_op_in_unsafe_fn)]

/// The palette entry adds nothing at this layer: transparent colour or zero opacity.
const SKIP: u8 = 0;
/// The entry covers whatever is below exactly: alpha 255 at opacity 1.
const OPAQUE: u8 = 1;
/// Anything else, blended with floating point as the reference does.
const BLEND: u8 = 2;

/// A palette colour packed as little-endian RGBA, so that storing it as a `u32` writes the
/// bytes r, g, b, a in that order.
#[inline]
pub fn pack(r: u8, g: u8, b: u8, a: u8) -> u32 {
    u32::from_le_bytes([r, g, b, a])
}

/// What storing `value` into a `Uint8ClampedArray` keeps (ECMAScript ToUint8Clamp).
#[inline]
pub fn to_uint8_clamp(value: f64) -> u8 {
    // `!(value > 0.0)` also catches NaN.
    if !(value > 0.0) {
        return 0;
    }
    if value >= 255.0 {
        return 255;
    }
    value.round_ties_even() as u8
}

/// One layer's view of the palette: what each index does when this layer is composited.
struct LayerTable {
    kind: [u8; 256],
    color: [u32; 256],
    alpha: [f64; 256],
}

impl LayerTable {
    fn new(palette: &[u32], opacity: f64) -> Box<LayerTable> {
        let mut table = Box::new(LayerTable {
            kind: [SKIP; 256],
            color: [0; 256],
            alpha: [0.0; 256],
        });
        for (index, &color) in palette.iter().take(256).enumerate() {
            let source_alpha = ((color >> 24) as f64 / 255.0) * opacity;
            table.color[index] = color;
            table.alpha[index] = source_alpha;
            table.kind[index] = if source_alpha <= 0.0 {
                SKIP
            } else if source_alpha == 1.0 {
                OPAQUE
            } else {
                // Includes NaN, which the reference blends (and so stores as 0).
                BLEND
            };
        }
        table
    }
}

/// True when every pixel names an index the palette has. The reference throws otherwise.
fn indices_in_palette(pixels: &[u8], palette_len: usize) -> bool {
    if palette_len >= 256 {
        return true;
    }
    let limit = palette_len as u8;
    let mut highest = 0u8;
    for chunk in pixels.chunks(1 << 14) {
        highest = chunk.iter().fold(highest, |high, &value| high.max(value));
        if highest >= limit {
            return false;
        }
    }
    true
}

/// Composites layers bottom first into straight-alpha RGBA, as `flattenFrame` does.
///
/// `layers` holds the visible layers that have a cel (opacity and that cel's pixels), bottom
/// first. Returns `false`, writing nothing meaningful, when the reference would throw.
///
/// The reference blends every layer at every pixel. This gets the same bytes with less work:
/// a pixel whose topmost visible colour is opaque (alpha 255 at opacity 1) ends up exactly that
/// colour, whatever is below, so layers are laid down as plain copies, top one winning, and only
/// pixels whose topmost colour is translucent go through the reference's float blend.
pub fn flatten(palette: &[u32], layers: &[(f64, &[u8])], output: &mut [u32]) -> bool {
    let pixel_count = output.len();
    for (_, pixels) in layers {
        if pixels.len() != pixel_count || !indices_in_palette(pixels, palette.len()) {
            return false;
        }
    }
    let tables: Vec<Box<LayerTable>> = layers
        .iter()
        .map(|&(opacity, _)| LayerTable::new(palette, opacity))
        .collect();
    let rows: Vec<&[u8]> = layers.iter().map(|&(_, pixels)| pixels).collect();
    let any_blend = tables
        .iter()
        .any(|table| table.kind[..palette.len().min(256)].contains(&BLEND));
    // `marks[p]` ends up non-zero when the topmost colour shown at `p` is translucent.
    let mut marks = if any_blend { vec![0u8; pixel_count] } else { Vec::new() };

    output.fill(0);
    // Fast lane: the opacity is an ordinary positive number, so "shows nothing" is exactly
    // "alpha 0", and a SIMD table lookup can lay the layer down 16 pixels at a time.
    let simd_ok = layers
        .iter()
        .all(|&(opacity, _)| opacity.is_finite() && opacity > 0.0);
    for (table, row) in tables.iter().zip(&rows) {
        if simd_ok && simd::available() && palette.len() <= simd::MAX_PALETTE {
            simd::lay_down(table, palette.len(), row, output, any_blend.then_some(&mut marks[..]));
        } else {
            lay_down_scalar(table, row, output, any_blend.then_some(&mut marks[..]));
        }
    }
    if any_blend {
        let mut cache = BlendCache::new(rows.len());
        for (index, &mark) in marks.iter().enumerate() {
            if mark != 0 {
                output[index] = cache.blend(&tables, &rows, index);
            }
        }
    }
    true
}

fn lay_down_scalar(
    table: &LayerTable,
    row: &[u8],
    output: &mut [u32],
    marks: Option<&mut [u8]>,
) {
    match marks {
        Some(marks) => {
            for ((out, mark), &value) in output.iter_mut().zip(marks.iter_mut()).zip(row) {
                let kind = table.kind[value as usize];
                if kind != SKIP {
                    *out = table.color[value as usize];
                    *mark = (kind == BLEND) as u8;
                }
            }
        }
        None => {
            for (out, &value) in output.iter_mut().zip(row) {
                if table.kind[value as usize] != SKIP {
                    *out = table.color[value as usize];
                }
            }
        }
    }
}

/// Remembers blended pixels by the colours that decide them: the topmost opaque one (below it
/// nothing matters) and every colour shown above it. Pixel art repeats the same few stacks, so
/// most translucent pixels are a lookup. Same inputs, same arithmetic, so the result is the
/// reference's either way.
struct BlendCache {
    enabled: bool,
    keys: Vec<u64>,
    values: Vec<u32>,
    last: Option<(u64, u32)>,
}

const CACHE_SLOTS: usize = 4096;

impl BlendCache {
    fn new(layer_count: usize) -> BlendCache {
        // A key holds one index byte per layer (7 at most), which layers count, and a used bit.
        let enabled = layer_count <= 7;
        BlendCache {
            enabled,
            keys: if enabled { vec![0; CACHE_SLOTS] } else { Vec::new() },
            values: if enabled { vec![0; CACHE_SLOTS] } else { Vec::new() },
            last: None,
        }
    }

    fn blend(&mut self, tables: &[Box<LayerTable>], rows: &[&[u8]], index: usize) -> u32 {
        // Below the topmost opaque colour nothing shows through, and the reference lands on
        // exactly that colour there, so blending can start at it.
        let mut start = 0;
        for layer in (0..rows.len()).rev() {
            if tables[layer].kind[rows[layer][index] as usize] == OPAQUE {
                start = layer;
                break;
            }
        }
        if !self.enabled {
            return blend_pixel(&tables[start..], &rows[start..], index);
        }
        let mut key = 1u64 << 63;
        for layer in start..rows.len() {
            let value = rows[layer][index];
            if tables[layer].kind[value as usize] != SKIP {
                key |= (value as u64) << (layer * 8) | 1u64 << (56 + layer);
            }
        }
        if let Some((last_key, last_value)) = self.last {
            if last_key == key {
                return last_value;
            }
        }
        let slot = (key.wrapping_mul(0x9e37_79b9_7f4a_7c15) >> 52) as usize % CACHE_SLOTS;
        let value = if self.keys[slot] == key {
            self.values[slot]
        } else {
            let value = blend_pixel(&tables[start..], &rows[start..], index);
            self.keys[slot] = key;
            self.values[slot] = value;
            value
        };
        self.last = Some((key, value));
        value
    }
}

/// The reference's per-pixel blend, bottom layer first.
fn blend_pixel(tables: &[Box<LayerTable>], rows: &[&[u8]], index: usize) -> u32 {
    let mut rgba = [0u8; 4];
    for (table, row) in tables.iter().zip(rows) {
        let value = row[index] as usize;
        if table.kind[value] == SKIP {
            continue;
        }
        let source_alpha = table.alpha[value];
        let source = table.color[value].to_le_bytes();
        let destination_alpha = rgba[3] as f64 / 255.0;
        let alpha = source_alpha + destination_alpha * (1.0 - source_alpha);
        for channel in 0..3 {
            rgba[channel] = to_uint8_clamp(
                (source[channel] as f64 * source_alpha
                    + rgba[channel] as f64 * destination_alpha * (1.0 - source_alpha))
                    / alpha,
            );
        }
        rgba[3] = to_uint8_clamp(alpha * 255.0);
    }
    u32::from_le_bytes(rgba)
}

/// One cel on its own as RGBA, as the timeline thumbnails draw it: an index the palette lacks,
/// or a colour with alpha 0, stays transparent black.
pub fn render_cel(palette: &[u32], pixels: &[u8], output: &mut [u32]) {
    let mut table = [0u32; 256];
    for (slot, &color) in table.iter_mut().zip(palette) {
        if color >> 24 > 0 {
            *slot = color;
        }
    }
    // An index past the palette reads as 0, transparent, from the zeroed tail of the table; the
    // SIMD lane only takes cels without one.
    let used = palette.len().min(256);
    if simd::available() && used <= simd::MAX_PALETTE && indices_in_palette(pixels, used) {
        simd::render(&table, used, pixels, output);
        return;
    }
    for (out, &value) in output.iter_mut().zip(pixels) {
        *out = table[value as usize];
    }
}

/// True when every byte is 0 (palette index 0 is transparent).
pub fn is_empty(pixels: &[u8]) -> bool {
    pixels
        .chunks(4096)
        .all(|chunk| chunk.iter().fold(0u8, |bits, &value| bits | value) == 0)
}

/// Blends one flattened frame faintly over `output`, as the editor's onion skin does: the
/// frame's alpha scaled by `weight`, its colour optionally pulled toward `tint`.
///
/// The result at a pixel depends only on the source and destination RGBA there, and pixel art
/// repeats a few colours, so results are remembered by that pair; a repeat is a lookup that
/// gives the same bytes the arithmetic would.
pub fn onion_blend(
    source: &[u8],
    output: &mut [u8],
    weight: f64,
    tint: Option<[f64; 3]>,
    tint_strength: f64,
) {
    let mut keys = vec![0u64; CACHE_SLOTS];
    let mut values = vec![0u32; CACHE_SLOTS];
    let mut filled = vec![false; CACHE_SLOTS];
    // With an ordinary weight, a transparent source pixel has source alpha exactly 0 and is
    // skipped; with NaN or infinity it is not, so then every pixel takes the arithmetic.
    let skip_transparent = weight.is_finite();
    for (src, out) in source.chunks_exact(4).zip(output.chunks_exact_mut(4)) {
        if skip_transparent && src[3] == 0 {
            continue;
        }
        let src_word = u32::from_le_bytes([src[0], src[1], src[2], src[3]]);
        let out_word = u32::from_le_bytes([out[0], out[1], out[2], out[3]]);
        let key = (src_word as u64) << 32 | out_word as u64;
        let slot = (key.wrapping_mul(0x9e37_79b9_7f4a_7c15) >> 52) as usize % CACHE_SLOTS;
        let value = if filled[slot] && keys[slot] == key {
            values[slot]
        } else {
            let mut rgba = out_word.to_le_bytes();
            onion_blend_pixel(src, &mut rgba, weight, tint, tint_strength);
            let value = u32::from_le_bytes(rgba);
            keys[slot] = key;
            values[slot] = value;
            filled[slot] = true;
            value
        };
        out.copy_from_slice(&value.to_le_bytes());
    }
}

/// The reference's arithmetic for one pixel.
fn onion_blend_pixel(
    src: &[u8],
    out: &mut [u8; 4],
    weight: f64,
    tint: Option<[f64; 3]>,
    tint_strength: f64,
) {
    let source_alpha = (src[3] as f64 / 255.0) * weight;
    if source_alpha <= 0.0 {
        return;
    }
    let destination_alpha = out[3] as f64 / 255.0;
    let alpha = source_alpha + destination_alpha * (1.0 - source_alpha);
    for channel in 0..3 {
        let color = match tint {
            Some(tint) => src[channel] as f64 * (1.0 - tint_strength) + tint[channel] * tint_strength,
            None => src[channel] as f64,
        };
        out[channel] = to_uint8_clamp(
            (color * source_alpha + out[channel] as f64 * destination_alpha * (1.0 - source_alpha))
                / alpha,
        );
    }
    out[3] = to_uint8_clamp(alpha * 255.0);
}

const BASE64_ALPHABET: &[u8; 64] =
    b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/// Standard base64 with padding, as `btoa` writes it. `output` must hold
/// `4 * ceil(len / 3)` bytes. Returns the length written.
pub fn base64_encode(input: &[u8], output: &mut [u8]) -> usize {
    let mut written = 0;
    let mut chunks = input.chunks_exact(3);
    for chunk in &mut chunks {
        let bits = (chunk[0] as u32) << 16 | (chunk[1] as u32) << 8 | chunk[2] as u32;
        output[written] = BASE64_ALPHABET[(bits >> 18) as usize & 63];
        output[written + 1] = BASE64_ALPHABET[(bits >> 12) as usize & 63];
        output[written + 2] = BASE64_ALPHABET[(bits >> 6) as usize & 63];
        output[written + 3] = BASE64_ALPHABET[bits as usize & 63];
        written += 4;
    }
    let rest = chunks.remainder();
    if !rest.is_empty() {
        let bits = (rest[0] as u32) << 16 | rest.get(1).map_or(0, |&byte| (byte as u32) << 8);
        output[written] = BASE64_ALPHABET[(bits >> 18) as usize & 63];
        output[written + 1] = BASE64_ALPHABET[(bits >> 12) as usize & 63];
        output[written + 2] = if rest.len() == 2 {
            BASE64_ALPHABET[(bits >> 6) as usize & 63]
        } else {
            b'='
        };
        output[written + 3] = b'=';
        written += 4;
    }
    written
}

const INVALID: u8 = 0xff;

const fn decode_table() -> [u8; 256] {
    let mut table = [INVALID; 256];
    let mut index = 0;
    while index < 64 {
        table[BASE64_ALPHABET[index] as usize] = index as u8;
        index += 1;
    }
    table
}

const BASE64_DECODE: [u8; 256] = decode_table();

/// Decodes canonical, padded base64 (what `base64_encode` and `btoa` write). Returns `None` for
/// anything else, including input that `atob` would still accept (whitespace, missing padding,
/// non-zero trailing bits), so the caller can hand it to `atob` and keep `atob`'s behaviour.
/// `output` must hold `3 * len / 4` bytes.
pub fn base64_decode(input: &[u8], output: &mut [u8]) -> Option<usize> {
    if input.len() % 4 != 0 {
        return None;
    }
    if input.is_empty() {
        return Some(0);
    }
    let padding = match (input[input.len() - 2], input[input.len() - 1]) {
        (b'=', b'=') => 2,
        (_, b'=') => 1,
        _ => 0,
    };
    let full = if padding > 0 { input.len() - 4 } else { input.len() };
    let mut written = 0;
    for chunk in input[..full].chunks_exact(4) {
        let a = BASE64_DECODE[chunk[0] as usize];
        let b = BASE64_DECODE[chunk[1] as usize];
        let c = BASE64_DECODE[chunk[2] as usize];
        let d = BASE64_DECODE[chunk[3] as usize];
        if (a | b | c | d) > 63 {
            return None;
        }
        let bits = (a as u32) << 18 | (b as u32) << 12 | (c as u32) << 6 | d as u32;
        output[written] = (bits >> 16) as u8;
        output[written + 1] = (bits >> 8) as u8;
        output[written + 2] = bits as u8;
        written += 3;
    }
    if padding > 0 {
        let last = &input[full..];
        let a = BASE64_DECODE[last[0] as usize];
        let b = BASE64_DECODE[last[1] as usize];
        if a > 63 || b > 63 {
            return None;
        }
        if padding == 2 {
            if b & 0x0f != 0 {
                return None;
            }
            output[written] = (a << 2) | (b >> 4);
            written += 1;
        } else {
            let c = BASE64_DECODE[last[2] as usize];
            if c > 63 || c & 0x03 != 0 {
                return None;
            }
            output[written] = (a << 2) | (b >> 4);
            output[written + 1] = (b << 4) | (c >> 2);
            written += 2;
        }
    }
    Some(written)
}

// ---------------------------------------------------------------------------------------------
// WebAssembly exports. Pointers are offsets into the module's memory; lengths count elements.
// ---------------------------------------------------------------------------------------------

static mut SCRATCH: Vec<u64> = Vec::new();

/// Returns a buffer of at least `bytes` bytes, 8-byte aligned, that stays valid until the next
/// call. Growing it can grow the module's memory, so callers re-read `memory.buffer` after.
#[no_mangle]
pub extern "C" fn reserve(bytes: usize) -> *mut u8 {
    // SAFETY: WebAssembly here is single-threaded, and the only reference to SCRATCH lives
    // within this call.
    let scratch = unsafe { &mut *core::ptr::addr_of_mut!(SCRATCH) };
    let words = bytes.div_ceil(8);
    if scratch.len() < words {
        scratch.resize(words, 0);
    }
    scratch.as_mut_ptr().cast()
}

/// Gives the scratch buffer's memory back, after a large document.
#[no_mangle]
pub extern "C" fn release() {
    // SAFETY: as in `reserve`.
    let scratch = unsafe { &mut *core::ptr::addr_of_mut!(SCRATCH) };
    *scratch = Vec::new();
}

/// # Safety
/// `palette` holds `palette_len` colours, `opacities` holds `layer_count` doubles, `pixels`
/// holds `layer_count * pixel_count` bytes (one layer after another), and `output` holds
/// `pixel_count` 4-byte-aligned words, all inside the module's memory.
#[no_mangle]
pub unsafe extern "C" fn flatten_layers(
    palette: *const u32,
    palette_len: usize,
    opacities: *const f64,
    pixels: *const u8,
    layer_count: usize,
    pixel_count: usize,
    output: *mut u32,
) -> u32 {
    // SAFETY: the caller's contract above.
    let (palette, opacities, pixels, output) = unsafe {
        (
            core::slice::from_raw_parts(palette, palette_len),
            core::slice::from_raw_parts(opacities, layer_count),
            core::slice::from_raw_parts(pixels, layer_count * pixel_count),
            core::slice::from_raw_parts_mut(output, pixel_count),
        )
    };
    let layers: Vec<(f64, &[u8])> = opacities
        .iter()
        .zip(pixels.chunks_exact(pixel_count.max(1)))
        .map(|(&opacity, row)| (opacity, row))
        .collect();
    flatten(palette, &layers, output) as u32
}

/// # Safety
/// `palette` holds `palette_len` colours, `pixels` holds `pixel_count` bytes and `output` holds
/// `pixel_count` 4-byte-aligned words, all inside the module's memory.
#[no_mangle]
pub unsafe extern "C" fn render_cel_rgba(
    palette: *const u32,
    palette_len: usize,
    pixels: *const u8,
    pixel_count: usize,
    output: *mut u32,
) {
    // SAFETY: the caller's contract above.
    let (palette, pixels, output) = unsafe {
        (
            core::slice::from_raw_parts(palette, palette_len),
            core::slice::from_raw_parts(pixels, pixel_count),
            core::slice::from_raw_parts_mut(output, pixel_count),
        )
    };
    render_cel(palette, pixels, output);
}

/// # Safety
/// `pixels` holds `len` bytes inside the module's memory.
#[no_mangle]
pub unsafe extern "C" fn cel_is_empty(pixels: *const u8, len: usize) -> u32 {
    // SAFETY: the caller's contract above.
    is_empty(unsafe { core::slice::from_raw_parts(pixels, len) }) as u32
}

/// # Safety
/// `source` and `output` each hold `pixel_count * 4` bytes inside the module's memory and do
/// not overlap.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn onion_blend_frame(
    source: *const u8,
    output: *mut u8,
    pixel_count: usize,
    weight: f64,
    tinted: u32,
    tint_r: f64,
    tint_g: f64,
    tint_b: f64,
    tint_strength: f64,
) {
    // SAFETY: the caller's contract above.
    let (source, output) = unsafe {
        (
            core::slice::from_raw_parts(source, pixel_count * 4),
            core::slice::from_raw_parts_mut(output, pixel_count * 4),
        )
    };
    let tint = (tinted != 0).then_some([tint_r, tint_g, tint_b]);
    onion_blend(source, output, weight, tint, tint_strength);
}

/// # Safety
/// `input` holds `len` bytes and `output` holds `4 * ceil(len / 3)` bytes inside the module's
/// memory, not overlapping.
#[no_mangle]
pub unsafe extern "C" fn base64_encode_bytes(input: *const u8, len: usize, output: *mut u8) -> usize {
    // SAFETY: the caller's contract above.
    let (input, output) = unsafe {
        (
            core::slice::from_raw_parts(input, len),
            core::slice::from_raw_parts_mut(output, len.div_ceil(3) * 4),
        )
    };
    base64_encode(input, output)
}

/// Returns the number of bytes written, or -1 when the input is not canonical base64.
///
/// # Safety
/// `input` holds `len` bytes and `output` holds `3 * len / 4` bytes inside the module's
/// memory, not overlapping.
#[no_mangle]
pub unsafe extern "C" fn base64_decode_bytes(input: *const u8, len: usize, output: *mut u8) -> i32 {
    // SAFETY: the caller's contract above.
    let (input, output) = unsafe {
        (
            core::slice::from_raw_parts(input, len),
            core::slice::from_raw_parts_mut(output, len / 4 * 3),
        )
    };
    match base64_decode(input, output) {
        Some(written) => written as i32,
        None => -1,
    }
}

mod simd;

#[cfg(test)]
mod tests;
