//! The chain the quality gate decides: its RGBA8 levels encoded in every family the job asks for,
//! kept where they read back within the bars, the stored family's always (`gate.rs`).
use super::{Baked, Source};
use crate::texture::blocks::{BlockFormat, Layout, FAMILIES};
use crate::texture::collect::AtlasTexture;
use crate::texture::gate::{cook_chain, warm_keeps, Cooked, Gate, GateSheet};
use crate::texture::reduce::{self, AtlasKind};
use rayon::prelude::*;

/// The chain of `readers` in the atlas of `kind`, its sheet from the textures that read it
/// (`GateSheet::of`, a `layout` their setting names winning over theirs).
pub(super) fn cook(
    source: &Source<'_>,
    kind: AtlasKind,
    readers: &[&AtlasTexture],
    layout: Option<Layout>,
) -> std::result::Result<Baked, &'static str> {
    let (o, size) = (source.o, source.size);
    let levels = source.chain(kind);
    let pixels = reduce::tail(&levels, source.first_level);
    let sheet = GateSheet::of(readers, layout);
    // Every family of the chain shares its key, the one folder its entry names: the stored family's
    // verdict says whether it kept the file's blocks (`gate::verdict_name`).
    let key = sheet.key(source.sha256);
    let (kept, keeps) = kept(source, &sheet, (&key, kind));
    let cook = |format, files| {
        let (kept, keeps) = if format == BlockFormat::STORED {
            (&kept[..], keeps)
        } else {
            (&[][..], false)
        };
        let chain = (&levels[..], kept, keeps);
        cook_chain(o, (&key, kind), format, &sheet, chain, size, files)
    };
    let (layouts, blocks, mut baked) = cook_families(&o.texture_formats, sheet.layout, cook);
    // The levels above the tail are the stored family's files: one that does not write —
    // full disk, forbidden folder — does not cost the tail, the entry comes out without a
    // baked level, the engine loads the source image, and the report says so.
    let baked_levels = if layouts[BlockFormat::STORED.index()].is_some() {
        source.first_level
    } else {
        0
    };
    baked.previews = source.entries(
        readers,
        (&key, kind),
        baked_levels,
        (&pixels, layouts, &blocks),
    )?;
    Ok(baked)
}

/// The chain cooked by `cook` in every family of `formats`, the job's order: the layout each kept
/// it in (`layout`), each one's tail blocks, and the gates and notes. The stored family first,
/// when the job cooks any — it keeps every chain it measures —: a chain whose stored files did
/// not write has no level file, in any family. The others then cook side by side, their decisions
/// gathered in the job's order.
fn cook_families(
    formats: &[BlockFormat],
    layout: Layout,
    cook: impl Fn(BlockFormat, bool) -> (Gate, Cooked) + Sync,
) -> ([Option<Layout>; FAMILIES], [Vec<u8>; FAMILIES], Baked) {
    let mut layouts: [Option<Layout>; FAMILIES] = [None; FAMILIES];
    let mut blocks: [Vec<u8>; FAMILIES] = Default::default();
    let mut baked = Baked::default();
    let (stored, others) = match formats.split_first() {
        Some((&stored, others)) => (Some(stored), others),
        None => (None, &[][..]),
    };
    debug_assert!(stored.is_none_or(|format| format == BlockFormat::STORED));
    let first = stored.map(|format| cook(format, true));
    let files = matches!(first, Some((_, Cooked::Kept(_))));
    let others: Vec<_> = others
        .par_iter()
        .map(|&format| cook(format, files))
        .collect();
    for (gate, cooked) in first.into_iter().chain(others) {
        match cooked {
            Cooked::Kept(tail) => {
                layouts[gate.format.index()] = Some(layout);
                blocks[gate.format.index()] = tail;
            }
            Cooked::Refused => {}
            Cooked::Failed(failure) => baked.add_note(failure),
        }
        baked.gates.push(gate);
    }
    (layouts, blocks, baked)
}

/// The file's own blocks the stored family of the chain `key` keeps, level by level, and whether
/// it keeps any: none for a file that stores no block of the layout, as for a job that cooks no
/// family, which reads none (`bake::one_image`); from the first carried level on for a warm chain
/// that keeps them (`warm_keeps`), whose levels below are its files'; every level otherwise.
fn kept<'s>(
    source: &'s Source<'_>,
    sheet: &GateSheet,
    (key, kind): (&str, AtlasKind),
) -> (Vec<Option<&'s [u8]>>, bool) {
    if !source.blocks.stores(sheet.layout) {
        return (Vec::new(), false);
    }
    let first = source.first_level;
    let warm = warm_keeps(source.o, (key, kind), sheet.layout, first);
    let from = if warm { first as usize } else { 0 };
    let kept = source.kept_blocks_from(sheet.layout, from);
    let keeps = warm || kept.iter().any(Option::is_some);
    (kept, keeps)
}
