//! The lone root thinned: once one cluster is left, coarser versions of it, one cluster each, for a
//! mesh that covers fewer pixels than its last cluster has triangles (`DagSettings::thin_root`).
//!
//! Each is a level of one group of one child, reduced and measured as any group (`reduce.rs`): the
//! cut draws it by the same error, on the same terms. Two versions at most, half the cluster, then a
//! quarter of that half: with the cluster they are the three coarsest levels, which the culling tree
//! tests at its root (`trillion3d_page_codec::culling`), so a copy they draw opens no more nodes than
//! before; a third version would send every copy of a middle size one step deeper. The thinning ends
//! early where no solve comes near its target, or where the border a cut made of the mesh, held as at
//! every level, leaves no room.
use super::*;

/// The most triangles a lone root keeps as it is: about what a mesh a few pixels wide shows.
const THIN: usize = 16;

/// The triangles a lone root of `triangles` is thinned to; none where it stays whole.
pub(in crate::dag) fn thinner(triangles: usize) -> Option<usize> {
    match triangles {
        ..=THIN => None,
        ..=DAG_CLUSTER_HALF => Some((triangles / 4).max(THIN / 2)),
        _ => Some(triangles / 2),
    }
}

/// Half a full cluster: the first version of one.
const DAG_CLUSTER_HALF: usize = DAG_CLUSTER_TRIANGLES / 2;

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
