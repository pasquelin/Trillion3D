//! The levels of a quick cut, laid: a level's clusters, runs of its triangles along a space-filling
//! curve (`along_curve`), and the one group that replaces the level below.
use crate::dag::{DagBuild, DagCluster, DagGroup};
use crate::runtime::CAPS;
use trillion3d_math::vector::vec3::point;
use trillion3d_page_codec::balls::points_ball;
use trillion3d_page_codec::clusters::{strip::constrained, Clustered};
use trillion3d_page_codec::partition::morton3;

/// No source corner starts a coarser cluster.
const NO_RANK: u32 = u32::MAX;

/// The clusters of a level's `indices` over `positions`, laid after those `built` holds; for a
/// coarser level, the outputs of the one group, of the error and ball of `above`, that replaces
/// every cluster of the level below.
pub(super) fn lay(
    built: &mut DagBuild,
    positions: &[f32],
    indices: &[u32],
    above: Option<(f64, [f64; 4])>,
) {
    let clustered = along_curve(positions, indices);
    let first = built.clusters.len();
    let mut from = 0;
    for to in clustered.ends {
        let corners = clustered.indices[from..to].to_vec();
        let sphere = points_ball(positions, &corners);
        let rank = above.map_or((from / 3) as u32, |_| NO_RANK);
        (built.clusters).push(DagCluster::leaf(corners, 0.0, sphere, rank));
        from = to;
    }
    let Some((error, sphere)) = above else {
        return;
    };
    let group = built.groups.len();
    let level = built.clusters[first - 1].level;
    let below = (0..first).filter(|&c| built.clusters[c].level == level);
    let children: Vec<usize> = below.collect();
    for &child in &children {
        let cluster = &mut built.clusters[child];
        cluster.group = Some(group);
        cluster.parent_error = error;
        cluster.parent_sphere = sphere;
    }
    let outputs: Vec<usize> = (first..built.clusters.len()).collect();
    for cluster in &mut built.clusters[first..] {
        cluster.level = level + 1;
        cluster.lod_error = error;
        cluster.sphere = sphere;
        cluster.parent_sphere = sphere;
        cluster.source = Some(group);
    }
    built.groups.push(DagGroup {
        level,
        error,
        sphere,
        children,
        outputs,
    });
}

/// Cells along the longest side of the box a triangle's centre is placed in on the curve.
const CURVE_CELLS: f64 = 1023.0;

/// The clusters of `indices` over `positions`: its triangles in the Morton order of their centres,
/// ties by rank, in runs of `CAPS.triangles`, each laid in strips once and halved where its strips
/// lay more vertices than the cap (`constrained`).
fn along_curve(positions: &[f32], indices: &[u32]) -> Clustered {
    let (low, high) = crate::dag::bounds::cluster_bounds(positions, indices);
    let side = (0..3).map(|k| high[k] - low[k]).fold(0.0, f64::max);
    let scale = if side > 0.0 { CURVE_CELLS / side } else { 0.0 };
    let triangles = indices.as_chunks::<3>().0;
    let mut order: Vec<(u32, u32)> = (triangles.iter().zip(0..))
        .map(|(t, rank)| {
            let [a, b, c] = t.map(|v| point(positions, v));
            let cell = |k: usize| ((a[k] + b[k] + c[k]) / 3.0 - low[k]) * scale;
            (morton3([0, 1, 2].map(|k| cell(k) as u32)), rank)
        })
        .collect();
    order.sort_unstable();
    let along: Vec<u32> = (order.iter())
        .flat_map(|&(_, rank)| triangles[rank as usize])
        .collect();
    let mut clustered = Clustered {
        indices: Vec::with_capacity(along.len()),
        ends: Vec::new(),
    };
    for run in along.chunks(CAPS.triangles * 3) {
        let laid = constrained(positions, run, CAPS.vertices);
        for corners in std::iter::once(laid.first).chain(laid.second) {
            clustered.indices.extend(corners);
            clustered.ends.push(clustered.indices.len());
        }
    }
    clustered
}
