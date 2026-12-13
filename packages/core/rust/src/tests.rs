use super::*;

/// A small deterministic generator, so the tests need no crates.
struct Rng(u64);
impl Rng {
    fn next(&mut self) -> u32 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        (self.0 >> 16) as u32
    }
}

/// The reference compositor as the TypeScript wrote it: every layer, bottom up, every pixel.
fn flatten_bottom_up(palette: &[u32], layers: &[(f64, &[u8])], pixel_count: usize) -> Vec<u32> {
    let tables: Vec<Box<LayerTable>> = layers
        .iter()
        .map(|&(opacity, _)| LayerTable::new(palette, opacity))
        .collect();
    let rows: Vec<&[u8]> = layers.iter().map(|&(_, row)| row).collect();
    (0..pixel_count)
        .map(|index| blend_pixel(&tables, &rows, index))
        .collect()
}

#[test]
fn clamp_matches_uint8_clamped_array() {
    assert_eq!(to_uint8_clamp(f64::NAN), 0);
    assert_eq!(to_uint8_clamp(-3.0), 0);
    assert_eq!(to_uint8_clamp(0.5), 0);
    assert_eq!(to_uint8_clamp(1.5), 2);
    assert_eq!(to_uint8_clamp(2.5), 2);
    assert_eq!(to_uint8_clamp(127.5), 128);
    assert_eq!(to_uint8_clamp(254.6), 255);
    assert_eq!(to_uint8_clamp(1e9), 255);
    assert_eq!(to_uint8_clamp(f64::INFINITY), 255);
}

#[test]
fn flatten_matches_the_test_in_flatten_test_ts() {
    // Two pixels: red at (0,0) on L1; blue at half opacity over both on L2.
    let palette = [pack(0, 0, 0, 0), pack(255, 0, 0, 255), pack(0, 0, 255, 255)];
    let l1 = [1u8, 0];
    let l2 = [2u8, 2];
    let mut output = [0u32; 2];
    assert!(flatten(&palette, &[(1.0, &l1), (0.5, &l2)], &mut output));
    assert_eq!(output[0].to_le_bytes(), [128, 0, 128, 255]);
    assert_eq!(output[1].to_le_bytes(), [0, 0, 255, 128]);
}

#[test]
fn top_down_shortcut_equals_bottom_up_blend() {
    let mut rng = Rng(0x9e3779b97f4a7c15);
    for round in 0..200 {
        let palette_len = 1 + (rng.next() % 40) as usize;
        let mut palette = vec![pack(0, 0, 0, 0)];
        for _ in 1..palette_len {
            let alpha = match rng.next() % 4 {
                0 => 0,
                1 | 2 => 255,
                _ => rng.next() as u8,
            };
            palette.push(pack(rng.next() as u8, rng.next() as u8, rng.next() as u8, alpha));
        }
        let pixel_count = 1 + (rng.next() % 300) as usize;
        let layer_count = 1 + (rng.next() % 6) as usize;
        let rows: Vec<Vec<u8>> = (0..layer_count)
            .map(|_| {
                (0..pixel_count)
                    .map(|_| {
                        if rng.next() % 3 == 0 {
                            0
                        } else {
                            (rng.next() as usize % palette_len) as u8
                        }
                    })
                    .collect()
            })
            .collect();
        let opacities = [1.0, 1.0, 0.5, 0.25, 0.999, 1.5, f64::NAN, 0.1];
        let layers: Vec<(f64, &[u8])> = rows
            .iter()
            .map(|row| (opacities[rng.next() as usize % opacities.len()], row.as_slice()))
            .collect();
        let mut output = vec![0u32; pixel_count];
        assert!(flatten(&palette, &layers, &mut output), "round {round}");
        assert_eq!(output, flatten_bottom_up(&palette, &layers, pixel_count), "round {round}");
    }
}

#[test]
fn flatten_refuses_indices_outside_the_palette_and_short_cels() {
    let palette = [pack(0, 0, 0, 0), pack(1, 2, 3, 255)];
    let mut output = [0u32; 2];
    assert!(!flatten(&palette, &[(1.0, &[0, 2])], &mut output));
    assert!(!flatten(&palette, &[(1.0, &[0])], &mut output));
    assert!(flatten(&palette, &[(1.0, &[1, 0])], &mut output));
}

#[test]
fn render_cel_leaves_alpha_zero_and_unknown_indices_transparent() {
    let palette = [pack(0, 0, 0, 0), pack(9, 8, 7, 255), pack(5, 5, 5, 0)];
    let mut output = [7u32; 4];
    render_cel(&palette, &[1, 2, 0, 200], &mut output);
    assert_eq!(output, [pack(9, 8, 7, 255), 0, 0, 0]);
}

#[test]
fn is_empty_finds_one_set_pixel_anywhere() {
    let mut pixels = vec![0u8; 70_000];
    assert!(is_empty(&pixels));
    assert!(is_empty(&[]));
    pixels[69_999] = 3;
    assert!(!is_empty(&pixels));
}

#[test]
fn onion_blend_skips_transparent_and_tints() {
    let source = [10, 20, 30, 255, 1, 1, 1, 0];
    let mut output = [0u8; 8];
    onion_blend(&source, &mut output, 0.5, Some([255.0, 64.0, 64.0]), 0.6);
    // colour = s * 0.4 + tint * 0.6; alone over nothing it keeps that colour at alpha 0.5.
    assert_eq!(output, [157, 46, 50, 128, 0, 0, 0, 0]);
}

#[test]
fn base64_round_trips_every_length() {
    let mut rng = Rng(42);
    for len in 0usize..200 {
        let input: Vec<u8> = (0..len).map(|_| rng.next() as u8).collect();
        let mut encoded = vec![0u8; len.div_ceil(3) * 4];
        let written = base64_encode(&input, &mut encoded);
        assert_eq!(written, encoded.len());
        let mut decoded = vec![0u8; encoded.len() / 4 * 3];
        let count = base64_decode(&encoded, &mut decoded).expect("canonical");
        assert_eq!(&decoded[..count], input.as_slice());
    }
    let mut out = [0u8; 8];
    assert_eq!(base64_encode(b"Man", &mut out), 4);
    assert_eq!(&out[..4], b"TWFu");
    assert_eq!(base64_encode(b"Ma", &mut out), 4);
    assert_eq!(&out[..4], b"TWE=");
}

#[test]
fn base64_decode_leaves_forgiving_input_to_atob() {
    let mut out = [0u8; 16];
    for text in [&b"TWE"[..], b"TW E=", b"TWF=", b"TQ=x", b"T===", b"TW\xffu", b"=TWE"] {
        assert_eq!(base64_decode(text, &mut out), None, "{:?}", text);
    }
    assert_eq!(base64_decode(b"", &mut out), Some(0));
}

#[test]
fn onion_cache_gives_the_arithmetic_result() {
    let mut rng = Rng(7);
    for weight in [0.2, 0.4, 1.0, 0.0, f64::NAN, 1.7] {
        let colors: Vec<[u8; 4]> = (0..6)
            .map(|index| {
                let alpha = [0, 255, 128, 255, 1, 255][index];
                [rng.next() as u8, rng.next() as u8, rng.next() as u8, alpha]
            })
            .collect();
        let source: Vec<u8> = (0..5000)
            .flat_map(|_| colors[rng.next() as usize % colors.len()])
            .collect();
        let start: Vec<u8> = (0..5000)
            .flat_map(|_| colors[rng.next() as usize % colors.len()])
            .collect();
        for tint in [None, Some([255.0, 64.0, 64.0])] {
            let mut cached = start.clone();
            onion_blend(&source, &mut cached, weight, tint, 0.6);
            let mut direct = start.clone();
            for (src, out) in source.chunks_exact(4).zip(direct.chunks_exact_mut(4)) {
                let mut rgba = [out[0], out[1], out[2], out[3]];
                onion_blend_pixel(src, &mut rgba, weight, tint, 0.6);
                out.copy_from_slice(&rgba);
            }
            assert_eq!(cached, direct, "weight {weight}");
        }
    }
}
