//! Reconstruction of the stored levels to RGBA8, level 0 first.
//!
//! The shared `image::blocks` base does the work (`Layout::rgba8`): `dds` and `ktx2` name their
//! codecs each in their own way, but once the layout is chosen, walking its pixels in contract
//! order is the same work, written once.
use super::header::Surface;
use super::{DATA_TRUNCATED, TOO_LARGE};
use crate::plugins::image::blocks::image;
use crate::plugins::image::{pixel_surface_bytes, DecodedImage, SourceBlocks, RGBA8_PIXEL_BYTES};
use trillion3d_math::scalar::mip_size;

/// Level 0 as the image, and the levels the file stores below it as RGBA8 bytes.
pub(super) fn decode(
    surface: &Surface,
    bytes: &[u8],
    max_alloc: u64,
) -> std::result::Result<(DecodedImage, Vec<Vec<u8>>), &'static str> {
    let sides = |level| {
        (
            mip_size(surface.width, level),
            mip_size(surface.height, level),
        )
    };
    let held = (0..surface.levels)
        .map(|level| {
            let (width, height) = sides(level);
            pixel_surface_bytes(width, height, RGBA8_PIXEL_BYTES)
        })
        .fold(0u64, u64::saturating_add);
    if held > max_alloc {
        return Err(TOO_LARGE);
    }
    let layout = surface.codec.layout();
    let mut at = surface.data;
    let mut levels = (0..surface.levels).map(|level| {
        let (width, height) = sides(level);
        let rgba = layout.rgba8(
            &bytes[at..],
            width as usize,
            height as usize,
            DATA_TRUNCATED,
        );
        at += layout.level_bytes(width, height) as usize;
        rgba
    });
    let first = levels.next().ok_or(DATA_TRUNCATED)??;
    let image = image(surface.width, surface.height, first, DATA_TRUNCATED)?;
    Ok((image, levels.collect::<Result<_, _>>()?))
}

/// The blocks of every stored level, as the file stores them, when its codec is one a pool samples
/// as is (`Codec::sampled_as_is`); `None` otherwise, and for a level the file cuts short. No more
/// than the file's bytes are copied.
pub(super) fn source(surface: &Surface, bytes: &[u8]) -> Option<SourceBlocks> {
    let codec = surface.codec.sampled_as_is()?;
    let layout = surface.codec.layout();
    let mut at = surface.data;
    let levels = (0..surface.levels)
        .map(|level| {
            let (width, height) = (
                mip_size(surface.width, level),
                mip_size(surface.height, level),
            );
            let size = layout.level_bytes(width, height) as usize;
            let level = bytes.get(at..at.checked_add(size)?)?.to_vec();
            at += size;
            Some(level)
        })
        .collect::<Option<_>>()?;
    Some(SourceBlocks { codec, levels })
}
