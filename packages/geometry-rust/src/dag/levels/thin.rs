//! The lone root thinned: once one cluster is left, coarser versions of it, one cluster each, for a
//! mesh that covers fewer pixels than its last cluster has triangles (`DagSettings::thin_root`).
//!
//! Each is a level of one group of one child, reduced and measured as any group (`reduce.rs`): the
//! cut draws it by the same error, on the same terms. A version has a quarter of the triangles of
//! the one below it, `THINNEST` at least: a chain under a third of a cluster in all. The thinning
//! ends where no solve reaches half the triangles — a border a cut made of the mesh holds it.
use super::*;

/// The fewest triangles a thinned root is asked to keep: a closed shape's volume at its least,
/// about what a mesh a few pixels wide shows.
const THINNEST: usize = 8;

/// The triangles a lone root of `triangles` is thinned to; none once a solve that few would not
/// halve it.
pub(in crate::dag) fn thinner(triangles: usize) -> Option<usize> {
    (triangles > 2 * THINNEST).then(|| (triangles / 4).max(THINNEST))
}

/// The plan of the level that thins the lone cluster `current` names among `dag`, over the
/// `vertices` of the level; none for any other count, or a cluster no thinner one stands for.
pub(super) fn plan_thinner(
    dag: &[DagCluster],
    current: &[usize],
    vertices: usize,
) -> Option<Planned> {
    let &[lone] = current else { return None };
    let thin_to = Some(thinner(dag[lone].triangles())?);
    Some(Planned {
        groups: vec![vec![0]],
        base: vertices as u32,
        one_group: true,
        thin_to,
    })
}
