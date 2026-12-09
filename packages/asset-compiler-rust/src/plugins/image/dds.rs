//! DDS driver (DirectDraw Surface): the header, the pixel format and the DXT10 extension are
//! parsed by hand. Compressed blocks are expanded by the `texture2ddecoder` crate.
//!
//! **No extra loss is added.** A BCn DDS has already lost what it had to lose at its encoder;
//! the driver only does the integer interpolation the codec defines, block by block,
//! with no filter, no extra rounding, no re-encoding. The source file is never modified.
//!
//! **The blocks travel beside the pixels.** A texture received already compressed for the GPU
//! keeps its blocks: for a codec an atlas pool samples as is (BC4, BC5, BC7,
//! `Codec::sampled_as_is`) the driver hands every stored level's blocks as the file stores them
//! when the bake asks for them (`ImageDecoder::decode_with_blocks`), and the bake keeps them wherever
//! they read back as the level (`texture/bake/kept.rs`) — no second encode (#51). The pixels stay: the chain's
//! reduction, the quality gate and the other families read them. BC1, BC2 and BC3 have no pool
//! of their own and are encoded from their pixels; BC6H (float HDR) is still refused here.
//!
//! Codecs declared one by one: BC1, BC2, BC3, BC4, BC5, BC7, and the uncompressed surfaces
//! RGBA8, BGRA8 and BGRX8. Everything else — float BC6H, signed variants, premultiplied-alpha
//! `DXT2`/`DXT4`, 16-bit formats, YUV, cubes, volumes, arrays — is a named refusal, never a
//! panic: an unreadable texture lets the engine fall back to white.
use super::{ImageDecoded, ImageDecoder, Plugin, SourceBlocks};

mod blocks;
mod codec;
mod header;

pub(super) static DDS: Dds = Dds;
pub(super) struct Dds;

/// Four-byte magic number that every DDS carries before its header.
const MAGIC: &[u8] = b"DDS ";

/// Fewer bytes than the header requires: the file is cut before it has said everything.
const HEADER_TRUNCATED: &str = "dds-header-truncated";
/// A header present but out of domain: announced size wrong, null dimension, absurd mips.
const HEADER_INVALID: &str = "dds-header-invalid";
/// A codec outside the declared list. The driver never guesses: it refuses by naming it.
const CODEC_UNSUPPORTED: &str = "dds-codec-unsupported";
/// A layout outside the simple plane: cube, volume, array, unexpected stride.
const LAYOUT_UNSUPPORTED: &str = "dds-layout-unsupported";
/// The header is consistent but the announced pixels are not all there.
const DATA_TRUNCATED: &str = "dds-data-truncated";
/// The image exceeds the received allocation ceiling: a refusal, never an attempted allocation.
const TOO_LARGE: &str = "dds-image-too-large";

impl Plugin for Dds {
    fn name(&self) -> &'static str {
        "dds"
    }
    /// The suffixes name what is carried through to the output: the transfer function and the
    /// stored levels, then the blocks handed as stored (#51). They were added with them, because
    /// the version enters the cache identity: an entry written when every surface was returned as
    /// sRGB, or its levels regenerated, carries a preview decoded twice.
    fn version(&self) -> &'static str {
        "dds-texture2ddecoder-0.1.2-transfert-mips-blocks"
    }
    fn extensions(&self) -> &'static [&'static str] {
        &["dds"]
    }
}

impl ImageDecoder for Dds {
    fn mime(&self) -> &'static str {
        "image/vnd.ms-dds"
    }
    /// The magic number is enough: it belongs only to this container. Header consistency is
    /// checked at decode, where it is reported instead of silencing the driver.
    fn accepts_head(&self, head: &[u8]) -> bool {
        head.starts_with(MAGIC)
    }
    fn dimensions(&self, bytes: &[u8]) -> std::result::Result<(u32, u32), &'static str> {
        let surface = header::parse(bytes)?;
        Ok((surface.width, surface.height))
    }
    /// Every stored level is read, the announced chain must fit in the file — a DDS that
    /// promises nine levels and carries only two is truncated, not half-good.
    fn decode(
        &self,
        bytes: &[u8],
        max_alloc: u64,
    ) -> std::result::Result<ImageDecoded, &'static str> {
        decoded(&header::parse(bytes)?, bytes, max_alloc)
    }
    /// The decode, and every stored level's blocks as the file stores them — no more than the
    /// file's bytes —, from one reading of its header.
    fn decode_with_blocks(
        &self,
        bytes: &[u8],
        max_alloc: u64,
    ) -> std::result::Result<(ImageDecoded, Option<SourceBlocks>), &'static str> {
        let surface = header::parse(bytes)?;
        let image = decoded(&surface, bytes, max_alloc)?;
        Ok((image, blocks::source(&surface, bytes)))
    }
}

/// The image of the surface `surface` of `bytes` and every stored level, decoded within
/// `max_alloc` bytes.
fn decoded(
    surface: &header::Surface,
    bytes: &[u8],
    max_alloc: u64,
) -> std::result::Result<ImageDecoded, &'static str> {
    let (image, mips) = blocks::decode(surface, bytes, max_alloc)?;
    Ok(ImageDecoded::new(image, surface.transfer).with_mips(mips))
}
