//! The images a library's graphs read (`decode`): each one's chain decoded once for the graphs by
//! the one image decoder, as a source's texture is (`chain_of`), the chain of a texture of the
//! source taken where the graph reads its file as stored in the same kind.
use super::super::chain_of;
use crate::texture::AtlasKind;
use crate::trace::surface::material::Texels;
use serde_json::{json, Value};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;

/// The atlas kind a texture is read in: colours decoded from sRGB, or data as stored.
pub(super) fn kind(srgb: bool) -> AtlasKind {
    match srgb {
        true => AtlasKind::Color,
        false => AtlasKind::Data,
    }
}

/// An image a graph's slot reads: its path from the source's folder, the atlas kind it is read in,
/// and whether its rows are read from the last.
pub(super) type Read = (String, AtlasKind, bool);

/// The chain of each of `images`, decoded as many at once as the job `o` admits less `reserved`
/// (`texture/admission.rs`), none for one that does not decode: the chain of a texture of the
/// source reading the same file in the same kind where `shared` holds one and the image is read
/// as stored, its rows in their order.
pub(super) fn decode(
    images: &[Read],
    (root, o, reserved): (&Path, &crate::Options, usize),
    shared: &BTreeMap<(PathBuf, AtlasKind), Arc<Texels>>,
) -> crate::Result<Vec<Option<Arc<Texels>>>> {
    let found = |(image, kind, flip): &Read| {
        let path = crate::support::uri::resolve_under(root, image).ok()?;
        (!flip).then(|| shared.get(&(path, *kind)).cloned())?
    };
    let listed: Vec<Value> = images
        .iter()
        .map(|(image, _, _)| json!({ "uri": image }))
        .collect();
    let declared = json!({ "images": listed });
    let source = (&declared, &[][..], root);
    let ranks: Vec<usize> = (0..images.len())
        .filter(|&at| found(&images[at]).is_none())
        .collect();
    let decoded = crate::texture::admission::decode_admitted(o, reserved, source, &ranks, |at| {
        let (_, kind, flip) = &images[at];
        chain_of(source, at, (*kind, *flip))
    })?;
    let mut decoded = ranks.into_iter().zip(decoded);
    Ok((images.iter().enumerate())
        .map(|(at, image)| match found(image) {
            Some(chain) => Some(chain),
            None => {
                let (rank, chain) = decoded.next().expect("an image not shared is decoded");
                debug_assert_eq!(rank, at);
                chain.map(Arc::new)
            }
        })
        .collect())
}
