//! 16-pixels-at-a-time palette lookups with WebAssembly SIMD (`i8x16.swizzle`), for palettes of
//! up to `MAX_PALETTE` colours. Each block of 16 palette entries is a swizzle table per colour
//! channel; an index outside a block's 16 entries swizzles to 0, so OR-ing the blocks gives the
//! entry. Outside wasm32 with simd128, `available()` is false and callers use their scalar loops.

use super::LayerTable;

/// More blocks than this and the swizzles cost more than the scalar loop.
pub const MAX_PALETTE: usize = 128;

#[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
mod imp {
    use super::*;
    use crate::{BLEND, SKIP};
    use core::arch::wasm32::*;

    pub fn available() -> bool {
        true
    }

    /// The palette split into channel planes: `planes[block][channel]` holds channel `channel`
    /// (r, g, b, a, then the blend flag) of entries `16 * block .. 16 * block + 16`.
    struct Planes {
        blocks: usize,
        planes: [[v128; 5]; MAX_PALETTE / 16],
    }

    fn planes(used: usize, entry: impl Fn(usize) -> (u32, bool)) -> Planes {
        let blocks = used.div_ceil(16).max(1);
        let mut bytes = [[[0u8; 16]; 5]; MAX_PALETTE / 16];
        for index in 0..blocks * 16 {
            let (color, blend) = if index < used { entry(index) } else { (0, false) };
            let [r, g, b, a] = color.to_le_bytes();
            let (block, lane) = (index / 16, index % 16);
            bytes[block][0][lane] = r;
            bytes[block][1][lane] = g;
            bytes[block][2][lane] = b;
            bytes[block][3][lane] = a;
            bytes[block][4][lane] = if blend { 0xff } else { 0 };
        }
        let mut planes = [[u8x16_splat(0); 5]; MAX_PALETTE / 16];
        for block in 0..blocks {
            for channel in 0..5 {
                // SAFETY: reading 16 bytes from a 16-byte array.
                planes[block][channel] =
                    unsafe { v128_load(bytes[block][channel].as_ptr().cast()) };
            }
        }
        Planes { blocks, planes }
    }

    /// Looks up 16 indices: the r, g, b, a and blend-flag planes.
    #[inline(always)]
    fn lookup(planes: &Planes, indices: v128) -> [v128; 5] {
        let mut out = [u8x16_splat(0); 5];
        for block in 0..planes.blocks {
            let local = u8x16_sub(indices, u8x16_splat((block * 16) as u8));
            for channel in 0..5 {
                out[channel] =
                    v128_or(out[channel], u8x16_swizzle(planes.planes[block][channel], local));
            }
        }
        out
    }

    /// Interleaves r, g, b, a planes into four vectors of four RGBA pixels each.
    #[inline(always)]
    fn interleave(r: v128, g: v128, b: v128, a: v128) -> [v128; 4] {
        let rg_lo = u8x16_shuffle::<0, 16, 1, 17, 2, 18, 3, 19, 4, 20, 5, 21, 6, 22, 7, 23>(r, g);
        let rg_hi =
            u8x16_shuffle::<8, 24, 9, 25, 10, 26, 11, 27, 12, 28, 13, 29, 14, 30, 15, 31>(r, g);
        let ba_lo = u8x16_shuffle::<0, 16, 1, 17, 2, 18, 3, 19, 4, 20, 5, 21, 6, 22, 7, 23>(b, a);
        let ba_hi =
            u8x16_shuffle::<8, 24, 9, 25, 10, 26, 11, 27, 12, 28, 13, 29, 14, 30, 15, 31>(b, a);
        [
            u8x16_shuffle::<0, 1, 16, 17, 2, 3, 18, 19, 4, 5, 20, 21, 6, 7, 22, 23>(rg_lo, ba_lo),
            u8x16_shuffle::<8, 9, 24, 25, 10, 11, 26, 27, 12, 13, 28, 29, 14, 15, 30, 31>(
                rg_lo, ba_lo,
            ),
            u8x16_shuffle::<0, 1, 16, 17, 2, 3, 18, 19, 4, 5, 20, 21, 6, 7, 22, 23>(rg_hi, ba_hi),
            u8x16_shuffle::<8, 9, 24, 25, 10, 11, 26, 27, 12, 13, 28, 29, 14, 15, 30, 31>(
                rg_hi, ba_hi,
            ),
        ]
    }

    /// Lays one layer over `output`: where the layer shows a colour, that colour replaces what is
    /// there, and `marks` records whether it is translucent. Needs every opacity to be finite and
    /// positive, so that an entry shows nothing exactly when its alpha is 0.
    pub fn lay_down(
        table: &LayerTable,
        used: usize,
        row: &[u8],
        output: &mut [u32],
        mut marks: Option<&mut [u8]>,
    ) {
        let planes = planes(used, |index| {
            let kind = table.kind[index];
            let color = if kind == SKIP { 0 } else { table.color[index] };
            (color, kind == BLEND)
        });
        let zero = u8x16_splat(0);
        let whole = row.len() / 16 * 16;
        let mut index = 0;
        while index < whole {
            // SAFETY: `index + 16 <= row.len() == output.len()`, and marks has that length too.
            unsafe {
                let indices = v128_load(row.as_ptr().add(index).cast());
                let [r, g, b, a, blend] = lookup(&planes, indices);
                let pixels = interleave(r, g, b, a);
                let out = output.as_mut_ptr().add(index).cast::<v128>();
                for (quarter, pixel) in pixels.into_iter().enumerate() {
                    let old = v128_load(out.add(quarter));
                    let shows = i32x4_ne(pixel, zero);
                    v128_store(out.add(quarter), v128_bitselect(pixel, old, shows));
                }
                if let Some(marks) = marks.as_deref_mut() {
                    let at = marks.as_mut_ptr().add(index).cast::<v128>();
                    let shows = u8x16_ne(a, zero);
                    v128_store(at, v128_bitselect(blend, v128_load(at), shows));
                }
            }
            index += 16;
        }
        let tail_marks = marks.map(|marks| &mut marks[whole..]);
        super::super::lay_down_scalar(table, &row[whole..], &mut output[whole..], tail_marks);
    }

    /// `output[p] = table[pixels[p]]`, 16 at a time. Every index must be below `used`.
    pub fn render(table: &[u32; 256], used: usize, pixels: &[u8], output: &mut [u32]) {
        let planes = planes(used, |index| (table[index], false));
        let whole = pixels.len() / 16 * 16;
        let mut index = 0;
        while index < whole {
            // SAFETY: `index + 16 <= pixels.len() == output.len()`.
            unsafe {
                let indices = v128_load(pixels.as_ptr().add(index).cast());
                let [r, g, b, a, _] = lookup(&planes, indices);
                let out = output.as_mut_ptr().add(index).cast::<v128>();
                for (quarter, pixel) in interleave(r, g, b, a).into_iter().enumerate() {
                    v128_store(out.add(quarter), pixel);
                }
            }
            index += 16;
        }
        for (out, &value) in output[whole..].iter_mut().zip(&pixels[whole..]) {
            *out = table[value as usize];
        }
    }
}

#[cfg(not(all(target_arch = "wasm32", target_feature = "simd128")))]
mod imp {
    use super::*;

    pub fn available() -> bool {
        false
    }

    pub fn lay_down(_: &LayerTable, _: usize, _: &[u8], _: &mut [u32], _: Option<&mut [u8]>) {
        unreachable!("callers check available()")
    }

    pub fn render(_: &[u32; 256], _: usize, _: &[u8], _: &mut [u32]) {
        unreachable!("callers check available()")
    }
}

pub use imp::{available, lay_down, render};
