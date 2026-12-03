//! The bounds of the DAG's clusters: the box a page draws in (`cluster_bounds`), and the balls
//! an error is projected through (`points_ball`, `balls_ball`), in single precision, which the page
//! codec holds for every builder that bounds a cluster, a group or a culling node
//! (`trillion3d_page_codec::balls`).
use trillion3d_math::geometry::aabb::{aabb_of, aabb_of_boxes};
use trillion3d_math::vector::vec3::point;
pub use trillion3d_page_codec::balls::{balls_ball, points_ball};
use trillion3d_page_codec::bits::grid::{Extent, PageGrid, Precision};
use trillion3d_page_codec::culling::CullingCluster;

/// Box of the vertices a cluster's triangles use; an empty cluster, or one whose low x is not
/// finite, gets a zero box.
pub fn cluster_bounds(positions: &[f32], indices: &[u32]) -> ([f64; 3], [f64; 3]) {
    let (min, max) = aabb_of(indices.iter().map(|&id| point(positions, id)));
    if !min[0].is_finite() {
        return ([0.0; 3], [0.0; 3]);
    }
    (min, max)
}

impl super::DagCluster {
    /// The box its page draws in, over `positions`: its own vertices' (`cluster_bounds`), merged
    /// with the whole cluster's for a half of one (`whole_box`, measured over the source
    /// positions), so that the box holds the positions it is asked over as well.
    pub fn drawn_box(&self, positions: &[f32]) -> ([f64; 3], [f64; 3]) {
        let own = cluster_bounds(positions, &self.indices);
        (self.whole_box).map_or(own, |whole| aabb_of_boxes([own, whole]))
    }
}

/// The DAG's clusters as the culling hierarchy's parts are made of them
/// (the compiler's `compiler::hierarchy::culling_parts`): each its box (`DagCluster::drawn_box`) over
/// `positions` — the positions its pages decode to —, level and replacement band.
pub fn culling_clusters(positions: &[f32], dag: &[super::DagCluster]) -> Vec<CullingCluster> {
    dag.iter()
        .map(|cluster| {
            let (min, max) = cluster.drawn_box(positions);
            CullingCluster {
                min,
                max,
                level: cluster.level,
                parent_sphere: cluster.parent_sphere,
                parent_error: cluster.parent_error,
            }
        })
        .collect()
}

/// The boxes of `clusters` over `positions`, each as the page that draws it is bounded
/// (`DagCluster::drawn_box`: the whole cluster's for a half of one), a cluster of the finest level
/// the one whose size sets the precision.
pub fn page_extents<'a>(
    positions: &[f32],
    clusters: impl IntoIterator<Item = &'a super::DagCluster>,
) -> Vec<Extent> {
    (clusters.into_iter())
        .map(|cluster| {
            let (low, high) = cluster.drawn_box(positions);
            Extent {
                low: low.map(|v| v as f32),
                high: high.map(|v| v as f32),
                finest: cluster.level == 0,
            }
        })
        .collect()
}

/// The grid of the pages that draw `extents`, the precisions `precision` names or the format's —
/// the compiler's primitives and world, and the run-time cut: refused when a cluster is too wide
/// for the coarsest precision.
pub fn page_grid(precision: Precision, extents: &[Extent]) -> crate::Result<PageGrid> {
    PageGrid::of(precision, extents).ok_or_else(|| {
        crate::CompilerError::new(
            "PAGE_ATTRIBUTE_RANGE",
            "A cluster is wider than the coarsest position grid holds",
        )
    })
}
