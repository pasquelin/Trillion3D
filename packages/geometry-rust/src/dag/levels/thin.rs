//! The lone root thinned: once one cluster is left, coarser versions of it, one cluster each, for a
//! mesh that covers fewer pixels than its last cluster has triangles (`DagSettings::thin_root`).
//!
//! Each is a level of one group of one child, reduced and measured as any group (`reduce.rs`): the
//! cut draws it by the same error, on the same terms. A version has half the triangles of the one
//! below it, as any level: a quarter in one step errs twice as much for the same triangles, so the
//! cut would take it twice as far away. The chain holds fewer triangles than the cluster it starts
//! from. It ends where no solve takes a quarter of the triangles away, or where the border a cut made
//! of the mesh, held as at every level, leaves no room.
use super::*;

/// The fewest triangles a thinned root is asked to keep: a closed shape's volume at its least,
/// about what a mesh a few pixels wide shows.
const THINNEST: usize = 8;
/// The most triangles a lone root keeps as it is: a box's, the shape most made at run time.
const WHOLE: usize = 12;

/// The triangles a lone root of `triangles` is thinned to; none where it stays whole.
pub(in crate::dag) fn thinner(triangles: usize) -> Option<usize> {
    (triangles > WHOLE).then(|| (triangles / 2).max(THINNEST))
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
