//! A texture's whole mip chain as the bakes read it, decoded once from its image by the one image
//! decoder (`plugins::image::decode`), whatever format it holds, and reduced as the engine reduces
//! it (`texture/reduce.rs`).
use crate::plugins::image::DecodedImage;
use crate::texture::{linear_to_srgb, preview_level_size, AtlasKind};
use crate::trace::surface::material::Texels;
use serde_json::Value;
use std::path::Path;
use trillion3d_math::scalar::unit_to_byte_f32;

/// The whole chain of image `image` of `source` read as `kind`, its rows from the last where
/// `flip` says so (`Texture.flipY`: the engine turns the picture as it uploads it, before its
/// levels are made), decoded once by the one image decoder (`plugins::image::decode`), whatever
/// format it holds (`bytes_of`); `None` when it does not decode, as the engine draws such a
/// texture white.
pub(super) fn chain_of(
    (g, bin, image_root): (&Value, &[u8], &Path),
    image: usize,
    (kind, flip): (AtlasKind, bool),
) -> Option<Texels> {
    let image = g.pointer(&format!("/images/{image}"))?;
    let decoded =
        crate::texture::source::with_image_bytes(g, bin, image_root, image, |bytes, _| {
            crate::plugins::image::decode(bytes, crate::texture::PREVIEW_MAX_ALLOC)
        })
        .ok()?;
    let mut rgba = bytes_of(decoded.image, kind)?;
    if flip {
        image::imageops::flip_vertical_in_place(&mut rgba);
    }
    Some(texels_of(rgba, kind))
}

/// The whole chain of `rgba` read as `kind` (`texture/reduce.rs`).
fn texels_of(rgba: image::RgbaImage, kind: AtlasKind) -> Texels {
    let (w, h) = rgba.dimensions();
    // The levels the chain reduces; level 0, the image's own texels, moved in rather than copied
    // (`reduce::chain` borrows it).
    let reduced: Vec<Option<Vec<u8>>> = crate::texture::reduce::chain(&rgba, &[], kind)
        .into_iter()
        .map(|bytes| match bytes {
            std::borrow::Cow::Owned(owned) => Some(owned),
            std::borrow::Cow::Borrowed(_) => None,
        })
        .collect();
    let mut raw = Some(rgba.into_raw());
    let levels = (reduced.into_iter().enumerate())
        .map(|(level, bytes)| {
            let (lw, lh) = preview_level_size(w, h, level as u32);
            let bytes = bytes.unwrap_or_else(|| raw.take().unwrap_or_default());
            (lw as usize, lh as usize, bytes)
        })
        .collect();
    Texels::new(levels, kind == AtlasKind::Color)
}

/// The decoder's image as the RGBA8 texels a chain is reduced from: bytes as they are; linear
/// floats — what high-dynamic-range formats decode to (`plugins::image::DecodedImage::RgbaF32`) —
/// written as a byte image of `kind` stores them, a colour atlas's colours in sRGB, every other
/// value on the unit interval, so the sampler reads back the same linear value
/// (`Texels::new`).
fn bytes_of(image: DecodedImage, kind: AtlasKind) -> Option<image::RgbaImage> {
    match image {
        DecodedImage::Rgba8(rgba) => Some(rgba),
        DecodedImage::RgbaF32 {
            width,
            height,
            data,
        } => {
            let byte = |(k, &value): (usize, &f32)| {
                if kind == AtlasKind::Color && k % 4 < 3 {
                    linear_to_srgb(value)
                } else {
                    unit_to_byte_f32(value)
                }
            };
            let bytes = data.iter().enumerate().map(byte).collect();
            image::RgbaImage::from_raw(width, height, bytes)
        }
    }
}
