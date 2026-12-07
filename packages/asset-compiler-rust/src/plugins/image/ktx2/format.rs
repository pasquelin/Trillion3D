//! `vkFormat` values the `ktx2` driver declares, one by one, and nothing else.
//!
//! A KTX 2.0 names its codec by Vulkan's `VkFormat` value, except when it carries a Basis
//! Universal payload: it then writes `VK_FORMAT_UNDEFINED` and lets its format descriptor say
//! what it contains. The numbers below are those of the Vulkan registry, cited in comments;
//! anything not on the list returns `None`, and it is the caller that turns that into a named
//! refusal.
//!
//! Off the list, on purpose: signed variants (BC4, BC5, EAC), BC6H and its floats, every
//! `VkFormat` of more than eight bits per channel, byte orders other than R, G, B, A, and the
//! thirteen ASTC footprints other than 4 × 4 — the four-line-row reconstruction of
//! `image::blocks` only knows how to walk four-pixel-high blocks.
//! The two unsigned EAC formats are an exception: they are expanded by `super::eac`, written
//! here. The external decoder brought them back to eight bits by truncation and read their
//! index field backwards; the neighbouring module says which of the two defects does what.
use super::eac;
use crate::plugins::image::blocks::{Layout, Order};
use crate::plugins::image::{BlockCodec, Transfer};
use texture2ddecoder::{
    decode_astc, decode_bc1, decode_bc1a, decode_bc2, decode_bc3, decode_bc4, decode_bc5,
    decode_bc7, decode_etc2_rgb, decode_etc2_rgba1, decode_etc2_rgba8,
};

/// `VK_FORMAT_UNDEFINED`: the container carries a Basis Universal payload.
pub(super) const UNDEFINED: u32 = 0;

/// `vkFormat` values that the Vulkan registry names `_SRGB`. They carry exactly the same
/// bytes as their `_UNORM` twins, which immediately follow or precede them in `layout` —
/// that is the only thing that separates them, and it changes the reading of the whole
/// texture.
const SRGB: &[u32] = &[43, 132, 134, 136, 138, 146, 148, 150, 152, 158];

/// Transfer function that this `vkFormat` **names**, when it names one. `VK_FORMAT_UNDEFINED`
/// — the container then carries a Basis Universal payload — names none: it is its format
/// descriptor that speaks, and failing that the convention.
pub(super) fn transfer(format: u32) -> Option<Transfer> {
    if SRGB.contains(&format) {
        return Some(Transfer::Srgb);
    }
    layout(format).map(|_| Transfer::Linear)
}

/// The codec an atlas pool samples as this `vkFormat` stores it, when it is one: the driver then
/// hands level 0's blocks beside its pixels (`SourceBlocks`). A subset of `layout`'s rows.
pub(super) fn sampled_as_is(format: u32) -> Option<BlockCodec> {
    Some(match format {
        // BC4_UNORM_BLOCK
        139 => BlockCodec::Bc4,
        // BC5_UNORM_BLOCK
        141 => BlockCodec::Bc5,
        // BC7_UNORM_BLOCK, BC7_SRGB_BLOCK
        145 | 146 => BlockCodec::Bc7,
        _ => return None,
    })
}

/// Layout of this `vkFormat`: the table that links a declared format to its bytes. The
/// `_SRGB` variants carry the same bytes as their `_UNORM`; `SRGB` says which.
pub(super) fn layout(format: u32) -> Option<Layout> {
    let blocks = Layout::blocks;
    Some(match format {
        // R8G8B8A8_UNORM, R8G8B8A8_SRGB
        37 | 43 => Layout::Pixels(Order::Rgba),
        // BC1_RGB_UNORM_BLOCK, BC1_RGB_SRGB_BLOCK: the block's alpha bit only encodes a black,
        // the surface is opaque.
        131 | 132 => blocks(8, decode_bc1),
        // BC1_RGBA_UNORM_BLOCK, BC1_RGBA_SRGB_BLOCK: the same block, one-bit alpha honoured.
        133 | 134 => blocks(8, decode_bc1a),
        // BC2_UNORM_BLOCK, BC2_SRGB_BLOCK
        135 | 136 => blocks(16, decode_bc2),
        // BC3_UNORM_BLOCK, BC3_SRGB_BLOCK
        137 | 138 => blocks(16, decode_bc3),
        // BC4_UNORM_BLOCK
        139 => blocks(8, decode_bc4),
        // BC5_UNORM_BLOCK
        141 => blocks(16, decode_bc5),
        // BC7_UNORM_BLOCK, BC7_SRGB_BLOCK
        145 | 146 => blocks(16, decode_bc7),
        // ETC2_R8G8B8_UNORM_BLOCK, ETC2_R8G8B8_SRGB_BLOCK
        147 | 148 => blocks(8, decode_etc2_rgb),
        // ETC2_R8G8B8A1_UNORM_BLOCK, ETC2_R8G8B8A1_SRGB_BLOCK
        149 | 150 => blocks(8, decode_etc2_rgba1),
        // ETC2_R8G8B8A8_UNORM_BLOCK, ETC2_R8G8B8A8_SRGB_BLOCK
        151 | 152 => blocks(16, decode_etc2_rgba8),
        // EAC_R11_UNORM_BLOCK
        153 => blocks(8, |level, width, height, image| {
            eac::planes(level, width, height, image, eac::R11)
        }),
        // EAC_R11G11_UNORM_BLOCK
        155 => blocks(16, |level, width, height, image| {
            eac::planes(level, width, height, image, eac::RG11)
        }),
        // ASTC_4x4_UNORM_BLOCK, ASTC_4x4_SRGB_BLOCK: the decoder also takes the block geometry, which
        // the format has not fixed; 4 x 4 is the only declared footprint.
        157 | 158 => blocks(16, |level, width, height, image| {
            decode_astc(level, width, height, 4, 4, image)
        }),
        _ => return None,
    })
}
