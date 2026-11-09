//! The images of a stored actor's flattened material: each one's role, its PNG where its chain is
//! not whole, its cooked chains — the tail the manifest carries, the layouts its families kept —,
//! its strength and its alpha. The levels above the tail are files of the texture store, named by
//! the chain's key: an actor read back is kept only while every one of them is there
//! (`levels_present`), else its cell is built again.
use crate::hlod::flatten::bake::publish::{Image, Role};
use crate::hlod::flatten::bake::Coverage;
use crate::manifest_binary::BakedLevels;
use crate::support::derived::record::{Fields, Record};
use crate::texture::{AtlasKind, Layout, PreviewSource, TexturePreview, FAMILIES};
use std::path::Path;

/// The roles by their stored rank.
const ROLES: [Role; 6] = [
    Role::Base,
    Role::Normal,
    Role::MetalRough,
    Role::Emission,
    Role::Occlusion,
    Role::Anisotropy,
];
/// The alphas by their stored rank.
const COVERAGES: [Coverage; 3] = [Coverage::Opaque, Coverage::Blend, Coverage::Mask];

fn rank_of<T: PartialEq>(all: &[T], value: &T) -> u8 {
    all.iter()
        .position(|v| v == value)
        .expect("every value is listed") as u8
}

fn write_preview(record: &mut Record, preview: &TexturePreview) {
    for word in [
        preview.texture,
        preview.image,
        preview.width,
        preview.height,
    ] {
        record.u32(word);
    }
    record.u32(preview.source.kind());
    record.u32(preview.source.buffer_view());
    record.text(&preview.sha256);
    record.u32(preview.kind.word());
    record.u32(preview.first_level);
    record.u32(preview.baked_levels);
    record.bytes(&preview.pixels);
    preview
        .layouts
        .iter()
        .for_each(|&layout| record.u32(Layout::word(layout)));
    preview
        .blocks
        .iter()
        .for_each(|blocks| record.bytes(blocks));
}

fn read_preview(fields: &mut Fields) -> Option<TexturePreview> {
    let [texture, image, width, height] = fields.array(Fields::u32)?;
    let source = match (fields.u32()?, fields.u32()?) {
        (0, _) => PreviewSource::Uri,
        (1, view) => PreviewSource::BufferView(view),
        _ => return None,
    };
    let sha256 = fields.text()?;
    let kind = AtlasKind::from_word(fields.u32()?)?;
    let (first_level, baked_levels) = (fields.u32()?, fields.u32()?);
    let pixels = fields.bytes()?;
    let mut layouts = [None; FAMILIES];
    for layout in &mut layouts {
        *layout = Layout::from_word(fields.u32()?)?;
    }
    let mut blocks: [Vec<u8>; FAMILIES] = Default::default();
    for family in &mut blocks {
        *family = fields.bytes()?;
    }
    Some(TexturePreview {
        texture,
        image,
        width,
        height,
        source,
        sha256,
        kind,
        first_level,
        baked_levels,
        pixels,
        layouts,
        blocks,
    })
}

/// A flattened material's images, whole.
pub(super) fn write_images(record: &mut Record, images: &[Image]) {
    record.size(images.len());
    for image in images {
        record.u8(rank_of(&ROLES, &image.role));
        record.option(image.png.as_deref(), Record::bytes);
        record.size(image.previews.len());
        image.previews.iter().for_each(|p| write_preview(record, p));
        record.option(image.strength, Record::f32);
        record.u8(rank_of(&COVERAGES, &image.coverage));
    }
}

/// The images `write_images` wrote.
pub(super) fn read_images(fields: &mut Fields) -> Option<Vec<Image>> {
    fields.list(1, |fields| {
        Some(Image {
            role: *ROLES.get(usize::from(fields.u8()?))?,
            png: fields.option(Fields::bytes)?,
            previews: fields.list(1, read_preview)?,
            strength: fields.option(Fields::f32)?,
            coverage: *COVERAGES.get(usize::from(fields.u8()?))?,
        })
    })
}

/// Whether every level file of the chains of `images` lies in the texture store under `native`,
/// as the reuse of a whole folder proves its own (`reuse_proof::check_textures`).
pub(crate) fn levels_present(native: &Path, images: &[Image]) -> bool {
    let levels: Vec<BakedLevels> = (images.iter().flat_map(|image| &image.previews))
        .map(|preview| BakedLevels {
            sha256: preview.sha256.clone(),
            kind: preview.kind.word(),
            first: preview.first_level,
            baked: preview.baked_levels,
            layouts: preview.layouts.map(Layout::word),
        })
        .collect();
    let none = serde_json::Value::Null;
    crate::compiler::cache::reuse_proof::check_textures(native, &none, &levels).is_ok()
}
