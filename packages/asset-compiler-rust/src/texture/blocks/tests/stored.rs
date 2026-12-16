//! A file's own blocks against the chain (#51): kept only where they read back as its level on
//! what the layout shows, and a two-channel chain measured on what the shader shows of it.
use crate::texture::blocks::quality::{encode_chain, reads_back_exactly, GATE_MAX_DELTA};
use crate::texture::blocks::*;

/// `count` eight-byte BC4 blocks of noise.
fn noise(count: usize, seed: u32) -> Vec<u8> {
    let mut state = seed;
    (0..count * 8)
        .map(|_| {
            state = state.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
            (state >> 24) as u8
        })
        .collect()
}

/// The `side` × `side` level `stored` decodes to on `layout`, the channel `ignored` of every texel
/// written `value`: read back as the level, and not once the byte `flipped` moves by one; the
/// pixels, flipped.
fn read_back_ignoring(
    stored: &[u8],
    side: u32,
    layout: Layout,
    (ignored, value): (usize, u8),
    flipped: usize,
) -> Vec<u8> {
    let size = (side, side);
    let mut pixels =
        decode::decode_level(stored, side, side, BlockFormat::Bc7, layout).expect("decodable");
    for texel in pixels.as_chunks_mut::<4>().0 {
        texel[ignored] = value;
    }
    assert!(reads_back_exactly(stored, &pixels, size, layout));
    pixels[flipped] ^= 1;
    assert!(!reads_back_exactly(stored, &pixels, size, layout));
    pixels
}

// Behaviour: BC4 blocks read back as a level when its red is theirs, whatever its other channels
// hold — the BC4 lane samples red alone —, and not when one red texel moves by one level.
#[test]
fn bc4_blocks_read_back_on_red_alone() {
    let stored = noise(4, 3);
    let layout = Layout::OneChannel;
    let pixels = read_back_ignoring(&stored, 8, layout, (1, 9), 4 * 9);
    // A level of partial blocks is never taken: a file pads them as it likes.
    assert!(!reads_back_exactly(
        &stored[..8],
        &pixels[..36],
        (3, 3),
        layout
    ));
}

// Behaviour: BC5 blocks read back as a level on X and Y; its Z, rebuilt by the shader, is not
// compared (a BC5 file decodes to Z = 0).
#[test]
fn bc5_blocks_read_back_on_x_and_y() {
    read_back_ignoring(&noise(2, 5), 4, Layout::TwoChannel, (2, 0), 1);
}

// Behaviour: a two-channel chain is measured on what the shader shows — X, Y and the Z it rebuilds
// from them —, not on the Z a file holds: a BC5 normal map, whose Z decodes to 0, passes the gate
// as one whose Z is written out.
#[test]
fn a_two_channel_chain_is_measured_on_the_z_the_shader_rebuilds() {
    // Gentle normals, X and Y within 0.3 of zero, Z left at 0 as a BC5 file decodes it.
    let byte = |v: f32| ((v + 1.0) * 127.5).round() as u8;
    let level: Vec<u8> = (0..64 * 64)
        .flat_map(|i| {
            let (x, y) = ((i % 64) as f32, (i / 64) as f32);
            [
                byte(0.3 * (x / 9.0).sin()),
                byte(0.3 * (y / 13.0).cos()),
                0,
                255,
            ]
        })
        .collect();
    let read = ([true, true, true, false], &[][..]);
    let codec = (BlockFormat::Bc7, Layout::TwoChannel);
    let (_, measure) = encode_chain(&[&level[..]], &[(64, 64)], codec, read, &[]);
    assert!(
        measure.max_delta <= GATE_MAX_DELTA,
        "largest gap {} on a BC5 normal map",
        measure.max_delta
    );
}
