//! The source of a build as a mesh build reads it (`input.rs`): its vertices built, its corners
//! welded and its triangles kept, for a build (`read_source`) and for a displacement (`laid_source`).
use super::*;

/// The refusal of a mesh of which no triangle is left to draw.
pub(crate) fn none_left() -> CompilerError {
    CompilerError::new(
        "INVALID_TRIANGLES",
        "Every triangle has two corners at one point",
    )
}

/// The source `indices` over `positions` and `attributes` as a mesh build reads it under
/// `settings` (`input.rs`): its vertices built, then its corners welded and its triangles kept — a
/// mesh with bones within the rules' skinned weld (`input::welded_skinned`), any other as
/// `kept_and_welded` keeps them —, with each kept triangle's rank among the source's. `Err` where
/// no triangle is left.
pub(super) fn read_source(
    positions: &[f32],
    attributes: DagAttributes,
    indices: &[u32],
    settings: &DagSettings<'_>,
) -> Result<(input::Built, Vec<u32>, Vec<u32>)> {
    let mut built = input::built(positions, attributes, indices, &settings.input);
    let skin = trillion3d_page_codec::FLAG_SKIN;
    let skinned = attributes.carried.iter().any(|a| a.flag == skin);
    let (indices, triangle_source) = {
        let _t = Timer::new(Phase::Weld);
        match skinned {
            true => input::welded_skinned(&mut built, settings.input.skinned_weld),
            false => kept_and_welded(&built, settings.drop_near_collapsed),
        }
    };
    if indices.is_empty() {
        return Err(none_left());
    }
    Ok((built, indices, triangle_source))
}

/// A mesh without bones as built, its triangles kept — those two of whose corners meet dropped
/// where `drop_near_collapsed` — and welded: the corners of the triangles kept, and each one's rank
/// among the source's triangles. The one reading of these steps, a build's (`build_levels`) and a
/// displacement's (`laid_source`).
fn kept_and_welded(built: &input::Built, drop_near_collapsed: bool) -> (Vec<u32>, Vec<u32>) {
    let (kept, ranks) =
        input::kept_triangles(&built.positions, &built.indices, drop_near_collapsed);
    let source = ranks.iter().map(|&t| built.source[t as usize]).collect();
    (input::welded(built, &kept), source)
}

/// A mesh without bones as the build's input lays it (`laid_source`): its positions, its
/// attributes and the corners of its triangles, each at the vertex it is welded to.
pub struct Laid {
    pub positions: Vec<f32>,
    pub attributes: Vec<trillion3d_page_codec::encode::Attribute>,
    pub indices: Vec<u32>,
}

/// The first steps of `build_dag` for a mesh without bones, and no more: the source read as a mesh
/// build reads it (`input.rs`) by `rules` — each vertex built, a triangle two of whose corners meet
/// dropped (`drop_near_collapsed`), every corner welded to the first vertex at its position that
/// matches it, every value held within its range and corrected — and returned, the vertices a
/// weld left alone among them. The mesh a displacement is baked into is this one
/// (`displace::bake`), its build then reading the result as made (`InputRules::as_made`).
pub fn laid_source(
    positions: &[f32],
    attributes: DagAttributes,
    indices: &[u32],
    (rules, drop_near_collapsed): (&InputRules, bool),
) -> Laid {
    let built = input::built(positions, attributes, indices, rules);
    let (welded, _) = kept_and_welded(&built, drop_near_collapsed);
    let grown = input::finished(built, &welded, (positions, attributes));
    let (laid, carried) = Grown::level(&grown, positions, attributes);
    Laid {
        positions: laid.to_vec(),
        attributes: carried.into_iter().cloned().collect(),
        indices: welded,
    }
}
