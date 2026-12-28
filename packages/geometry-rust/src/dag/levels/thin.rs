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
//!
//! The two solves cost about 3 ms in the browser's kernels whatever the mesh, against 0.2 ms for the
//! whole cut of a mesh of one cluster: a small mesh is not thinned (`THIN_FROM`).
use super::*;
use crate::simplify::region::{surface_area, SolvedRegion};

/// The versions a lone root is thinned to at most.
const VERSIONS: usize = 2;
/// The least triangles of a climb whose lone root is thinned: the solves then add less than a fifth
/// to its cut.
const THIN_FROM: usize = 4 * DAG_CLUSTER_TRIANGLES;
/// The most triangles a lone root keeps as it is: about what a mesh a few pixels wide shows.
const THIN: usize = 16;
/// The least share of the lone root's surface a version keeps: a tuft whose blades it drops, or a net
/// whose wires, shows less of itself at any size, which the distance to the surface left does not say.
const AREA_KEPT: f32 = 0.8;

/// What a version of a lone root is solved to.
#[derive(Clone, Copy)]
pub(in crate::dag) struct Thinner {
    /// Its triangles: half of what it is made from.
    pub to: usize,
    /// The least surface it shows.
    area: f32,
}

impl Thinner {
    /// Whether `solved` stands for the lone root: its solve came near its target, and kept the
    /// surface it shows (`AREA_KEPT`).
    pub(in crate::dag) fn takes(&self, solved: &SolvedRegion<'_>) -> bool {
        2 * solved.indices.len() / 3 <= 3 * self.to
            && surface_area(&solved.positions, &solved.indices) >= self.area
    }
}

/// Whether a climb over the clusters `current` names among `dag` holds enough triangles for its lone
/// root to be thinned.
pub(super) fn worth(dag: &[DagCluster], current: &[usize]) -> bool {
    current.iter().map(|&id| dag[id].triangles()).sum::<usize>() >= THIN_FROM
}

/// The plan of the level that thins the lone cluster `current` names among `dag`, over the
/// `positions` of the level, once `made` levels thinned it; `area`, the least surface a version
/// shows, set by the first. None for any other count, a cluster that stays whole or one thinned
/// enough.
pub(super) fn plan_thinner(
    (dag, current): (&[DagCluster], &[usize]),
    positions: &[f32],
    made: usize,
    area: &mut f32,
) -> Option<Planned> {
    let &[lone] = current else { return None };
    let triangles = dag[lone].triangles();
    if made == VERSIONS || triangles <= THIN {
        return None;
    }
    if made == 0 {
        *area = AREA_KEPT * surface_area(positions, &dag[lone].indices);
    }
    Some(Planned {
        groups: vec![vec![0]],
        base: (positions.len() / 3) as u32,
        one_group: true,
        thinner: Some(Thinner {
            to: triangles / 2,
            area: *area,
        }),
    })
}
