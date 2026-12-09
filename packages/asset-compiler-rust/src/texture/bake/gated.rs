//! The chain the quality gate decides: its RGBA8 levels encoded in every family the job asks for,
//! kept where they read back within the bars, the stored family's always (`gate.rs`).
use super::{Baked, Source};
use crate::texture::blocks::{BlockFormat, Layout, FAMILIES};
use crate::texture::collect::AtlasTexture;
use crate::texture::gate::{cook_chain, stored_verdict, Cooked, Gate, GateSheet, Stored};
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
    let stored = kept(source, &sheet, (&key, kind));
    let cook = |format, files| {
        let stored = stored.as_ref().filter(|_| format == BlockFormat::STORED);
        cook_chain(
            o,
            (&key, kind),
            format,
            &sheet,
            (&levels[..], stored),
            size,
            files,
        )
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

/// What the stored family of the chain `key` knows of its file's blocks (`Stored`), its verdict
/// read once here: none for a file that stores no block of the layout, as for a job that cooks no
/// family, which reads none (`bake::one_image`). A warm chain that keeps them — its
/// `-stored-blocks` verdict there with its files — reads back its tail's blocks alone, the levels
/// below being its files'; any other reads back every level, and one that keeps none reads its
/// verdict as any chain does.
fn kept<'s>(
    source: &'s Source<'_>,
    sheet: &GateSheet,
    (key, kind): (&str, AtlasKind),
) -> Option<Stored<'s>> {
    if !source.blocks.stores(sheet.layout) {
        return None;
    }
    let (o, layout, first) = (source.o, sheet.layout, source.first_level);
    if let Some(verdict) = stored_verdict(o, (key, kind), layout, (true, first)) {
        let blocks = source.kept_blocks_from(layout, first as usize);
        return Some(Stored {
            blocks,
            keeps: true,
            verdict: Some(verdict),
        });
    }
    let blocks = source.kept_blocks_from(layout, 0);
    let keeps = blocks.iter().any(Option::is_some);
    let verdict = match keeps {
        true => None,
        false => stored_verdict(o, (key, kind), layout, (false, first)),
    };
    Some(Stored {
        blocks,
        keeps,
        verdict,
    })
}
