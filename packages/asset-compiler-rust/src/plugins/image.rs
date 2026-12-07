//! Image driver contract: recognize a format, decode its pixels.
//!
//! One driver per format, selected by its extension or its magic number. What the registry does not
//! recognize comes back as a named report reason — never as a compilation failure: an unreadable
//! texture lets the engine fall back to white, it interrupts nothing.
use super::Plugin;
use std::path::Path;

pub(crate) mod blocks;
mod bmp;
mod crate_image;
mod dds;
mod decoded;
mod exr;
mod gif;
mod hdr;
mod icc;
mod jpeg;
mod ktx2;
mod png;
mod psd;
mod straight;
mod tga;
mod tiff;
mod webp;

pub use decoded::{BlockCodec, DecodedImage, ImageDecoded, SourceBlocks, Transfer};

/// Version of the image driver contract. Changing it requires rereading every driver, and
/// invalidates caches: since `image-plugin-3`, a driver returns an `ImageDecoded` — the pixels, the
/// transfer function the file declares, and named reasons for what it declared that the output
/// cannot carry.
pub const VERSION: &str = "image-plugin-3";

/// The registry: one driver per format. Adding a format means a module and a line here.
pub static DECODERS: &[&dyn ImageDecoder] = &[
    &png::PNG,
    &jpeg::JPEG,
    &tga::TGA,
    &tiff::TIFF,
    &dds::DDS,
    &webp::WEBP,
    &exr::EXR,
    &hdr::HDR,
    &ktx2::KTX2,
    &psd::PSD,
    &bmp::BMP,
    &gif::GIF,
];

/// A texture 2³² texels on a side has only thirty-three levels: beyond that, the field is lying.
/// `dds` and `ktx2` read this count from their respective headers and apply the same bound.
const MAX_LEVELS: u32 = 33;

/// Bytes occupied by one pixel of the float variant: four channels of four bytes.
const FLOAT_PIXEL_BYTES: u64 = 16;

/// Bytes occupied by one RGBA8 pixel.
const RGBA8_PIXEL_BYTES: u64 = 4;

/// The thirty-two-bit little-endian word at this offset, as the headers of the block containers
/// (`dds`, `ktx2`) store every field: their header's length is checked before they read it.
pub(super) fn word(bytes: &[u8], at: usize) -> u32 {
    crate::support::le::u32_at(bytes, at)
        .expect("a header field inside the length that was checked")
}

/// The head of a block container: `bytes` hold the `header_end` bytes of its header and start with its
/// `magic`, else the refusal in `refusals` — `(truncated, invalid)` — that names which.
pub(super) fn check_head(
    bytes: &[u8],
    (magic, header_end): (&[u8], usize),
    (truncated, invalid): (&'static str, &'static str),
) -> std::result::Result<(), &'static str> {
    if bytes.len() < header_end {
        return Err(truncated);
    }
    if !bytes.starts_with(magic) {
        return Err(invalid);
    }
    Ok(())
}

/// Bytes the floating-point mip chain of an image of `pixels` texels holds beyond its decoded
/// pixels (`texture/hdr.rs`), for the drivers of the wide formats.
fn wide_chain_bytes(pixels: usize) -> usize {
    pixels.saturating_mul(crate::texture::hdr::CHAIN_BYTES_PER_PIXEL)
}

/// Bytes of a `width` × `height` surface of uncompressed pixels, `per_pixel` bytes each.
/// `saturating_mul` keeps a lying dimension honest, where an overflowing multiply would let it
/// through: absurd dimensions give an absurd need, hence a refusal.
fn pixel_surface_bytes(width: u32, height: u32, per_pixel: u64) -> u64 {
    u64::from(width)
        .saturating_mul(u64::from(height))
        .saturating_mul(per_pixel)
}

/// The allocation ceiling of a surface, checked before decoding anything, at `pixel_bytes` bytes
/// per pixel. Emptiness is not judged here: `dds` and `ktx2` refuse it when reading their header,
/// the pixel drivers in `budget`.
fn surface_budget(
    width: u32,
    height: u32,
    pixel_bytes: u64,
    max_alloc: u64,
    too_large: &'static str,
) -> std::result::Result<(), &'static str> {
    if pixel_surface_bytes(width, height, pixel_bytes) > max_alloc {
        return Err(too_large);
    }
    Ok(())
}

/// What a pixel driver checks before allocating anything: an image of at least one pixel whose
/// surface fits under the received ceiling, counted at `pixel_bytes` bytes per pixel (sixteen for
/// the float drivers). An overrun is a report reason — the calling driver's — never an attempted
/// allocation then a panic.
fn budget(
    width: u32,
    height: u32,
    pixel_bytes: u64,
    max_alloc: u64,
    too_large: &'static str,
) -> std::result::Result<(), &'static str> {
    if width == 0 || height == 0 {
        return Err("image-empty");
    }
    surface_budget(width, height, pixel_bytes, max_alloc, too_large)
}

/// An image driver. It never returns an empty image and never panics: an unexpected byte is a
/// report reason, a stable string that the manifest counts.
pub trait ImageDecoder: Plugin + Sync {
    /// MIME type published in the intermediate glTF for an image of this format.
    fn mime(&self) -> &'static str;
    /// Recognizes the format from its first bytes.
    fn accepts_head(&self, head: &[u8]) -> bool;
    /// Reads dimensions without materializing pixels, for texture-job admission.
    fn dimensions(&self, bytes: &[u8]) -> std::result::Result<(u32, u32), &'static str> {
        let extension = self.extensions().first().ok_or("image-format-unknown")?;
        let format = image::ImageFormat::from_extension(extension).ok_or("image-format-unknown")?;
        crate_image::dimensions(bytes, format, None)
    }
    /// Bytes the mip chain of this image holds beyond the decoded pixels, in floating point
    /// (`texture/hdr.rs`, `reduce::chain_wide`), for an image of `pixels` texels: what admission
    /// adds to its working set. None for an image stored at eight bits or fewer.
    fn chain_bytes(&self, _bytes: &[u8], _pixels: usize) -> usize {
        0
    }
    /// Expanded container payload held alongside pixels, before any codec runs.
    fn expanded_payload_bytes(&self, _bytes: &[u8]) -> std::result::Result<usize, &'static str> {
        Ok(0)
    }
    /// The blocks the file stores in a codec an atlas pool samples as is, as it stores them, read
    /// under this allocation ceiling; `None` for any other codec. Only the bake asks for them, beside
    /// a decode of the same bytes: a decode alone copies no block (#51).
    fn stored_blocks(&self, _bytes: &[u8], _max_alloc: u64) -> Option<SourceBlocks> {
        None
    }
    /// Decodes, and hands the blocks the file stores in a codec an atlas pool samples as is: what
    /// the bake asks for. By default the decode and no block.
    fn decode_with_blocks(
        &self,
        bytes: &[u8],
        max_alloc: u64,
    ) -> std::result::Result<(ImageDecoded, Option<SourceBlocks>), &'static str> {
        Ok((self.decode(bytes, max_alloc)?, None))
    }
    /// Decodes under this allocation ceiling. A larger image is a refusal, not a panic.
    fn decode(
        &self,
        bytes: &[u8],
        max_alloc: u64,
    ) -> std::result::Result<ImageDecoded, &'static str>;
}

/// The driver that claims this path's extension.
pub fn by_extension(path: &Path) -> Option<&'static dyn ImageDecoder> {
    let name = path.file_name()?.to_str()?;
    super::claiming(DECODERS, &super::extension_of(name)?)
}

/// The blocks these bytes store in a codec an atlas pool samples as is (`ImageDecoder::stored_blocks`).
pub fn stored_blocks(bytes: &[u8], max_alloc: u64) -> Option<SourceBlocks> {
    by_head(bytes)?.stored_blocks(bytes, max_alloc)
}

/// These bytes decoded, and the blocks they store in a codec sampled as is
/// (`ImageDecoder::decode_with_blocks`).
pub fn decode_with_blocks(
    bytes: &[u8],
    max_alloc: u64,
) -> std::result::Result<(ImageDecoded, Option<SourceBlocks>), &'static str> {
    by_head(bytes)
        .ok_or("image-format-unknown")?
        .decode_with_blocks(bytes, max_alloc)
}

/// Levels a KTX2 driver has inflated from Zstandard on this thread: what proves a level inflated
/// once (#51).
#[cfg(test)]
pub(crate) fn ktx2_inflations() -> u32 {
    ktx2::inflations()
}

/// The driver that recognizes these bytes.
pub fn by_head(bytes: &[u8]) -> Option<&'static dyn ImageDecoder> {
    DECODERS
        .iter()
        .copied()
        .find(|decoder| decoder.accepts_head(bytes))
}

/// Every extension in the registry, in driver order: that is the order in which a neighbouring
/// decodable file is looked up next to a texture we cannot read.
pub fn extensions() -> impl Iterator<Item = &'static str> {
    DECODERS
        .iter()
        .flat_map(|decoder| decoder.extensions().iter().copied())
}

/// Decodes bytes through the driver that recognizes them. A format outside the registry yields the
/// report reason `image-format-unknown`.
pub fn decode(bytes: &[u8], max_alloc: u64) -> std::result::Result<ImageDecoded, &'static str> {
    by_head(bytes)
        .ok_or("image-format-unknown")?
        .decode(bytes, max_alloc)
}
