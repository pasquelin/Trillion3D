//! The blocks are proved against an independent decoder: `texture2ddecoder`,
//! which reconstructs BC7 and ASTC by the specification and shares no line with
//! the writers here. What it reads back bounds the loss, format by format.
#[cfg(test)]
mod bc7_bytes;
#[cfg(test)]
pub(crate) mod etc2;
#[cfg(test)]
mod stored;
#[cfg(test)]
pub(crate) mod two_channel;
use super::*;

pub(super) fn decode(bytes: &[u8], width: u32, height: u32, format: BlockFormat) -> Vec<u8> {
    decode::decode_level(bytes, width, height, format, Layout::Rgba).expect("decodable")
}

/// A level encoded in `format` and `layout`, its blocks the bytes a level of its size takes, then
/// read back by the independent decoder.
pub(super) fn round_trip(
    rgba: &[u8],
    (width, height): (u32, u32),
    format: BlockFormat,
    layout: Layout,
) -> Vec<u8> {
    let level = encode_level(rgba, width, height, format, layout);
    assert_eq!(level.len(), level_block_bytes(width, height));
    decode::decode_level(&level, width, height, format, layout).expect("decodable")
}

/// The RGBA layout of a level in one family.
fn encoded(rgba: &[u8], width: u32, height: u32, format: BlockFormat) -> Vec<u8> {
    encode_level(rgba, width, height, format, Layout::Rgba)
}

pub(super) fn psnr(a: &[u8], b: &[u8]) -> f64 {
    let mse = a
        .iter()
        .zip(b)
        .map(|(&x, &y)| (f64::from(x) - f64::from(y)).powi(2))
        .sum::<f64>()
        / a.len() as f64;
    if mse == 0.0 {
        f64::INFINITY
    } else {
        10.0 * (255.0f64 * 255.0 / mse).log10()
    }
}

/// A textured image the way a photograph is: one luminance relief shared by the
/// three colours, a faint grain over it, an alpha ramp. Channels that vary
/// independently — one gradient per channel — describe a plane a single segment
/// cannot hold, and a block of them costs ten decibels more in every codec.
pub(super) fn photo(width: u32, height: u32) -> Vec<u8> {
    let mut rgba = Vec::with_capacity((width * height * 4) as usize);
    for y in 0..height {
        for x in 0..width {
            let relief = 128.0 + 70.0 * (x as f32 / 5.0).sin() * (y as f32 / 7.0).cos();
            let grain = ((x * 7 + y * 13) % 5) as f32 - 2.0;
            let channel = |scale: f32| (relief * scale + grain).clamp(0.0, 255.0) as u8;
            rgba.extend([
                channel(1.0),
                channel(0.8),
                channel(0.55),
                (255 - (y * 40 / height)) as u8,
            ]);
        }
    }
    rgba
}

pub(super) fn constant(rgba: [u8; 4]) -> Vec<u8> {
    rgba.repeat(16)
}

// Behaviour: a constant block whose bytes every channel can carry decodes
// exactly, in both formats — the fit costs nothing on a flat colour.
#[test]
fn flat_blocks_decode_exactly_where_the_range_holds_the_byte() {
    for (format, colour) in [
        (BlockFormat::Bc7, [200u8, 100, 50, 254]),
        (BlockFormat::Bc7, [201, 101, 51, 255]),
        (
            BlockFormat::Astc,
            [ise::unquantise(70), ise::unquantise(3), 0, 255],
        ),
    ] {
        let block = encoded(&constant(colour), 4, 4, format);
        assert_eq!(block.len(), BLOCK_BYTES);
        assert_eq!(decode(&block, 4, 4, format), constant(colour), "{format:?}");
    }
}

// Behaviour: the 192-level endpoint range, packed with trits, decodes through an
// independent reader to the level nearest each byte — every byte of the range.
#[test]
fn astc_endpoints_reach_every_level_of_their_range() {
    let mut seen = std::collections::BTreeSet::new();
    for byte in 0..=255u8 {
        let expected = ise::unquantise(ise::quantise(f32::from(byte)));
        assert!(
            u8::abs_diff(expected, byte) <= 2,
            "byte {byte} → {expected}"
        );
        let block = encoded(&constant([byte; 4]), 4, 4, BlockFormat::Astc);
        assert_eq!(
            decode(&block, 4, 4, BlockFormat::Astc)[0],
            expected,
            "byte {byte}"
        );
        seen.insert(expected);
    }
    assert_eq!(seen.len(), ise::LEVELS);
}

// Behaviour: on a textured image the loss stays bounded — the batch's declared
// pixel cost — and every level of odd size pads by whole blocks.
#[test]
fn textured_levels_decode_within_the_declared_loss() {
    for (format, floor) in [(BlockFormat::Bc7, 38.0), (BlockFormat::Astc, 38.0)] {
        for (width, height) in [(64u32, 48u32), (13, 7), (1, 1), (2, 130)] {
            let source = photo(width, height);
            let level = encoded(&source, width, height, format);
            assert_eq!(level.len(), level_block_bytes(width, height));
            let quality = psnr(&decode(&level, width, height, format), &source);
            assert!(
                quality >= floor,
                "{format:?} {width}×{height}: {quality:.1} dB"
            );
        }
    }
}

// Behaviour: the same bytes in, the same bytes out — the cache key rests on it.
#[test]
fn encoding_is_deterministic() {
    let source = photo(32, 32);
    for format in BlockFormat::ALL {
        for layout in [Layout::Rgba, Layout::TwoChannel] {
            let once = encode_level(&source, 32, 32, format, layout);
            assert_eq!(once, encode_level(&source, 32, 32, format, layout));
            assert_eq!(once.len(), 64 * BLOCK_BYTES);
        }
    }
}

// Behaviour: the engine fills slot 0 of a block pool with one constant block per
// format — mirror of `WHITE_TAIL` in `packages/sdk-browser/src/materials/texture/blockFormats.ts`
// — and an independent decoder reads both as opaque white: BC7 mode 6 with every
// endpoint at its maximum, ASTC a void-extent block of 16-bit ones.
#[test]
fn the_white_blocks_the_engine_pins_decode_to_opaque_white() {
    let bc7 = [
        0xC0, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0x01, 0, 0, 0, 0, 0, 0, 0,
    ];
    let astc = [
        0xFC, 0xFD, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF,
        0xFF,
    ];
    for (format, block) in [(BlockFormat::Bc7, bc7), (BlockFormat::Astc, astc)] {
        assert_eq!(
            decode(&block, 4, 4, format),
            constant([255; 4]),
            "{format:?}"
        );
    }
}

// Behaviour: the three-rung search of `nearest_rung` is exact on both ladders —
// what a full search over every rung would choose, for every position.
#[test]
fn the_nearest_rung_shortcut_matches_a_full_search_on_both_ladders() {
    for ladder in [
        [
            0u8, 4, 9, 13, 17, 21, 26, 30, 34, 38, 43, 47, 51, 55, 60, 64,
        ]
        .to_vec(),
        [0u8, 9, 18, 27, 37, 46, 55, 64].to_vec(),
    ] {
        let rungs: Vec<f32> = ladder.iter().map(|&w| f32::from(w) / 64.0).collect();
        for step in -50..=1050 {
            let t = step as f32 / 1000.0;
            let texels = [[t * 255.0, 0.0, 0.0, 0.0]; 16];
            let full = rungs
                .iter()
                .enumerate()
                .min_by(|a, b| (a.1 - t).abs().partial_cmp(&(b.1 - t).abs()).unwrap())
                .unwrap()
                .0 as u8;
            let got = fit::assign(&texels, &rungs, [0.0; 4], [255.0, 0.0, 0.0, 0.0])[0];
            assert!(
                (rungs[got as usize] - t).abs() <= (rungs[full as usize] - t).abs() + 1e-6,
                "t = {t}: shortcut {got}, full {full}"
            );
        }
    }
}

// Behaviour: a red-to-green ramp, orthogonal to a grey seed, keeps its axis (was flat, 14 dB).
// Sixteen equal steps on one block land on BC7 mode 6's sixteen weights: 45 dB,
// once the encoder's axis search no longer starts from grey (`vendor/block_compression`,
// `compute_axis`) — before, its one-subset modes came out flat and partitions won at 33 to 35.
#[test]
fn a_ramp_orthogonal_to_the_grey_diagonal_keeps_its_axis() {
    let ramp = |t: u8| [t * 16, 255 - t * 16, 128, 255];
    let rgba: Vec<u8> = (0..16u8).flat_map(ramp).collect();
    let quality = |format| {
        let blocks = encode_level(&rgba, 4, 4, format, Layout::Rgba);
        psnr(&decode(&blocks, 4, 4, format), &rgba)
    };
    for (format, floor) in [(BlockFormat::Bc7, 45.0), (BlockFormat::Astc, 30.0)] {
        let measured = quality(format);
        assert!(measured >= floor, "{format:?}: {measured:.1} dB");
    }
}
