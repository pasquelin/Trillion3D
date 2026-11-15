use super::*;
use crate::testing::{build_of, grid};

/// A grid's DAG: the positions its clusters index, the source triangles and the clusters.
pub(super) fn build(n: usize) -> (Vec<f32>, Vec<u32>, Vec<DagCluster>) {
    let (positions, indices) = grid(n);
    let (dag, _, _, drawn) = build_of(&positions, &indices);
    (drawn, indices, dag)
}

/// A grid's positions and indices, its level-zero clusters with their external edges, and the
/// groups made of them.
pub(super) struct Grouped {
    pub positions: Vec<f32>,
    pub indices: Vec<u32>,
    pub clusters: Vec<Vec<u32>>,
    pub outer: Vec<Vec<u8>>,
    pub groups: Vec<Vec<usize>>,
}

/// The level-zero clusters of a grid and the groups the builder makes of them at every level.
pub(super) fn grouped(n: usize) -> Grouped {
    let (positions, indices) = grid(n);
    let Cut {
        clusters,
        mut outer,
    } = cluster_triangles(&positions, &indices, DAG_CLUSTER_TRIANGLES, &[]).expect("clusters");
    let lists: Vec<&[u32]> = clusters.iter().map(|c| c.as_slice()).collect();
    let weld = weld_positions(&positions, &indices);
    let adjacency = cluster_adjacency(&lists, &mut outer, &weld);
    let sources = vec![None; clusters.len()];
    let boxes: Vec<_> = lists
        .iter()
        .map(|list| cluster_box(&positions, list))
        .collect();
    let bounds = trillion3d_page_codec::clusters::vertex_bounds(&positions);
    let groups = group_clusters(&boxes, bounds, &sources, &adjacency);
    Grouped {
        positions,
        indices,
        clusters,
        outer,
        groups,
    }
}

mod boundary;
mod cut_border;
mod cut_fans;
mod cut_holding;
mod grown;
mod levels;
mod ownership;
mod soup;
mod spheres;
mod stalls;
mod welds;
mod window_panes;
