//! The chains a texture's setting settles without the gate (`setting.rs`): one channel in BC4
//! blocks (`alpha`), one channel kept to the bit in eight-bit texels (`grayscale`,
//! `displacementmap`), or no block at all (`vectorDisplacementmap`). The setting is the asking:
//! nothing is measured, the chain is what was asked.
use super::write::{write_levels, LEVEL_WRITE_FAILED};
use super::{stored_family, Baked, Source};
use crate::texture::blocks::{encode_channel, encode_one_channel, BlockFormat, Layout, FAMILIES};
use crate::texture::collect::AtlasTexture;
use crate::texture::reduce::{self, AtlasKind};
use crate::texture::*;

/// The key the chains of a setting live under: the source's fingerprint, the atlas and the codec.
fn key(sha256: &str, kind: AtlasKind, codec: &str) -> String {
    crate::hash(format!("{sha256}-{}-{codec}", kind.name()).as_bytes())
}

/// The chain of `readers` in the atlas of `kind` as BC4 blocks of its first channel, the family
/// `BlockFormat::STORED` holds: its tail in the sidecar, its levels above it as files. A job that
/// cooks no family keeps the chain lossless. A level the file stores in BC4 keeps its blocks where
/// they read back as the level's first channel, the one the BC4 lane samples
/// (`Source::kept_blocks`), never encoded a second time (#51).
pub(super) fn cook_one_channel(
    source: &Source<'_>,
    kind: AtlasKind,
    readers: &[&AtlasTexture],
) -> std::result::Result<Baked, &'static str> {
    let pixels = reduce::tail(&source.chain(kind), source.first_level);
    cook_blocks(
        source,
        kind,
        readers,
        Layout::OneChannel,
        pixels,
        ONE_CHANNEL_CELL,
        |kept, pixels, w, h| kept.map_or_else(|| encode_one_channel(pixels, w, h), <[u8]>::to_vec),
    )
}

/// The chain of `readers` in the atlas of `kind` as the eight-bit texels of one channel, the family
/// `BlockFormat::STORED` holds: the red channel for `Layout::Gray`, the alpha channel for
/// `Layout::Displacement`. The tail's RGBA8 texels hold what the engine reads of the chain — the
/// channel in RGB and opaque for a grey, in all four for a displacement — so that a lane that
/// decodes no block reads the same. A job that cooks no family keeps the chain lossless.
pub(super) fn cook_channel(
    source: &Source<'_>,
    kind: AtlasKind,
    readers: &[&AtlasTexture],
    layout: Layout,
) -> std::result::Result<Baked, &'static str> {
    let channel = if layout == Layout::Displacement { 3 } else { 0 };
    let mut pixels = reduce::tail(&source.chain(kind), source.first_level);
    for texel in pixels.as_chunks_mut::<4>().0 {
        let value = texel[channel];
        let alpha = if layout == Layout::Displacement {
            value
        } else {
            255
        };
        texel.copy_from_slice(&[value, value, value, alpha]);
    }
    cook_blocks(
        source,
        kind,
        readers,
        layout,
        pixels,
        BLOCK_CELL,
        move |_, level, w, h| encode_channel(level, w, h, channel),
    )
}

/// The chain of `readers` in the atlas of `kind` in `layout`'s blocks, `encode` giving a level's
/// blocks from the file's own ones kept for it in `layout`'s codec (`Source::kept_blocks`), if
/// any, and its RGBA8 texels, and `cell` cutting its files; `pixels` the tail's RGBA8 texels. A
/// chain that keeps a file's blocks lives under a key of its own (`Source::chain_seed`); a job
/// that cooks no family writes no file, and its chain keeps the image's key.
fn cook_blocks(
    source: &Source<'_>,
    kind: AtlasKind,
    readers: &[&AtlasTexture],
    layout: Layout,
    pixels: Vec<u8>,
    cell: Cell,
    encode: impl Fn(Option<&[u8]>, &[u8], u32, u32) -> Vec<u8> + Sync,
) -> std::result::Result<Baked, &'static str> {
    let file = BlockFormat::STORED.file_name(layout);
    if source.o.texture_formats.is_empty() {
        return lossless_pixels(
            source,
            kind,
            readers,
            &key(source.sha256, kind, file),
            &pixels,
        );
    }
    let kept = source.kept_blocks(layout);
    let key = key(
        &source.chain_seed(kept.iter().any(Option::is_some)),
        kind,
        file,
    );
    let (levels, size, first) = (source.chain(kind), source.size, source.first_level);
    let blocks_of = |level: usize| {
        let (w, h) = preview_level_size(size.0, size.1, level as u32);
        encode(kept.get(level).copied().flatten(), &levels[level], w, h)
    };
    let tail: Vec<u8> = (first as usize..levels.len()).flat_map(blocks_of).collect();
    let written = {
        let _t = crate::support::perf::Timer::new(crate::support::perf::Phase::TextureWrite);
        write_levels(
            source.o,
            &key,
            kind,
            size,
            (file, false),
            first,
            |level, (w, h)| Ok(tile_records(&blocks_of(level), w, h, cell)),
        )
    };
    let mut baked = Baked::default();
    if written.is_err() {
        baked.add_note(LEVEL_WRITE_FAILED);
    }
    let baked_levels = written.as_ref().map_or(0, |&count| count);
    let (layouts, blocks) = stored_family(layout, written.is_ok().then_some(tail));
    baked.previews = source.entries(
        readers,
        (&key, kind),
        baked_levels,
        (&pixels, layouts, &blocks),
    )?;
    Ok(baked)
}

/// The chain of `readers` in the atlas of `kind` with no block: its tail in RGBA8 and no level
/// file, the engine reads the source image.
pub(super) fn cook_lossless(
    source: &Source<'_>,
    kind: AtlasKind,
    readers: &[&AtlasTexture],
) -> std::result::Result<Baked, &'static str> {
    let pixels = reduce::tail(&source.chain(kind), source.first_level);
    lossless_pixels(
        source,
        kind,
        readers,
        &key(source.sha256, kind, "lossless"),
        &pixels,
    )
}

/// The same with the tail's RGBA8 texels given.
fn lossless_pixels(
    source: &Source<'_>,
    kind: AtlasKind,
    readers: &[&AtlasTexture],
    key: &str,
    pixels: &[u8],
) -> std::result::Result<Baked, &'static str> {
    let blocks: [Vec<u8>; FAMILIES] = Default::default();
    let previews = source.entries(readers, (key, kind), 0, (pixels, [None; FAMILIES], &blocks))?;
    Ok(Baked {
        previews,
        ..Baked::default()
    })
}
