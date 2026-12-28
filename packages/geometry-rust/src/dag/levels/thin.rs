//! The lone root thinned: once one cluster is left, coarser versions of it, one cluster each, for a
//! mesh that covers fewer pixels than its last cluster has triangles (`DagSettings::thin_root`).
//!
//! Each is a level of one group of one child, reduced and measured as any group (`reduce.rs`): it
//! halves the triangles, as any level does, and the cut draws it by the same error, on the same terms.
//! `VERSIONS` at most: with the cluster they are the three coarsest levels, which the culling tree
//! tests at its root (`trillion3d_page_codec::culling`), so a copy they draw opens no more nodes than
//! before; one more would send every copy of a middle size a step deeper. The thinning ends early
//! where no solve comes near its target, or where the border a cut made of the mesh, held as at every
//! level, leaves no room.
use super::*;
use crate::simplify::region::{surface_area, SolvedRegion};

/// The versions a lone root is thinned to at most.
const VERSIONS: usize = 2;
/// The most triangles a lone root keeps as it is: about what a mesh a few pixels wide shows.
const THIN: usize = 16;
/// The least share of its surface a version keeps: a tuft whose blades it drops, or a net whose
/// wires, shows less of itself at any size, which the distance to the surface left does not say.
const AREA_KEPT: f32 = 0.8;

/// The triangles a lone root of `triangles` is thinned to; none where it stays whole.
pub(in crate::dag) fn thinner(triangles: usize) -> Option<usize> {
    (triangles > THIN).then_some(triangles / 2)
}

/// Whether `solved`, a lone root of surface `area` thinned to `to` triangles, stands for it: its solve
/// came near its target, and kept the surface it shows (`AREA_KEPT`).
pub(in crate::dag) fn thins(solved: &SolvedRegion<'_>, to: usize, area: f32) -> bool {
    2 * solved.indices.len() / 3 <= 3 * to
        && surface_area(&solved.positions, &solved.indices) >= AREA_KEPT * area
}

/// The plan of the level that thins the lone cluster `current` names among `dag`, over the
/// `vertices` of the level, once `made` levels thinned it; none for any other count, a cluster that
/// stays whole or one thinned enough.
pub(super) fn plan_thinner(
    (dag, current): (&[DagCluster], &[usize]),
    vertices: usize,
    made: usize,
) -> Option<Planned> {
    if made == VERSIONS {
        return None;
    }
    let &[lone] = current else { return None };
    let thin_to = Some(thinner(dag[lone].triangles())?);
    Some(Planned {
        groups: vec![vec![0]],
        base: vertices as u32,
        one_group: true,
        thin_to,
    })
}
