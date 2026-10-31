//! Helpers the tests of this crate and of the compiler share: a seeded sequence, a grid's triangles,
//! the shapes they make, and a shape's hierarchy.
pub mod random;

use crate::dag::{
    build_dag, DagAttributes, DagBuild, DagCluster, DagGroup, DagStrategy, GroupTally,
};

/// Two triangles per quad of an `nx × ny` grid, corners named by `vertex(x, y)`: the one
/// quad split every grid fixture of the crate shares.
pub fn grid_indices(nx: usize, ny: usize, vertex: impl Fn(usize, usize) -> u32) -> Vec<u32> {
    let mut indices = Vec::with_capacity(nx * ny * 6);
    for y in 0..ny {
        for x in 0..nx {
            let (a, b, c, d) = (
                vertex(x, y),
                vertex(x + 1, y),
                vertex(x, y + 1),
                vertex(x + 1, y + 1),
            );
            indices.extend([a, b, c, b, d, c]);
        }
    }
    indices
}

/// Displaced grid: a manifold sheet with enough detail that simplification has work to do.
pub fn grid(n: usize) -> (Vec<f32>, Vec<u32>) {
    let w = n + 1;
    let mut positions = Vec::with_capacity(w * w * 3);
    for y in 0..w {
        for x in 0..w {
            let fx = x as f32;
            let fy = y as f32;
            positions.extend([fx, fy, (fx * 0.31).sin() * (fy * 0.27).cos() * 2.0]);
        }
    }
    let indices = grid_indices(n, n, |x, y| (y * w + x) as u32);
    (positions, indices)
}

/// A grid rolled onto a cylinder of radius 8: a smooth curved surface.
pub fn cylinder(n: usize) -> (Vec<f32>, Vec<u32>) {
    let (mut positions, indices) = grid(n);
    for p in positions.as_chunks_mut::<3>().0 {
        let angle = p[0] / n as f32 * 3.0;
        (p[0], p[2]) = (8.0 * angle.cos(), 8.0 * angle.sin() + p[2] * 0.1);
    }
    (positions, indices)
}

/// Full mesh DAG, no UVs, no cancel point, and the positions its clusters index: the source's,
/// then every vertex a reduction placed.
pub fn build_of(
    positions: &[f32],
    indices: &[u32],
) -> (Vec<DagCluster>, Vec<DagGroup>, Vec<GroupTally>, Vec<f32>) {
    let DagBuild {
        clusters: dag,
        groups,
        tallies,
        grown,
        ..
    } = build_dag(
        positions,
        DagAttributes::default(),
        indices,
        DagStrategy::QemEndpoints,
        &|| Ok(()),
    )
    .expect("dag");
    let drawn = grown.map_or_else(|| positions.to_vec(), |grown| grown.positions);
    (dag, groups, tallies, drawn)
}

impl DagCluster {
    /// A cluster for a test that varies what the cut reads of it: its triangles' `indices`, its
    /// `level`, the errors `(lod_error, parent_error)` and the links `(group, source)` — no ball, no
    /// halved box, the earliest source triangle first.
    pub fn for_test(
        indices: Vec<u32>,
        level: usize,
        (lod_error, parent_error): (f64, f64),
        (group, source): (Option<usize>, Option<usize>),
    ) -> Self {
        Self {
            indices,
            level,
            lod_error,
            parent_error,
            sphere: [0.0; 4],
            whole_box: None,
            parent_sphere: [0.0; 4],
            source_rank: 0,
            group,
            source,
        }
    }
}
