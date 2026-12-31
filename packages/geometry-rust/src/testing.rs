//! Helpers the tests of this crate and of the compiler share: a seeded sequence, a grid's triangles,
//! the shapes they make, boxes as a modeller writes them, and a shape's hierarchy.
pub mod boxes;
#[cfg(test)]
pub mod exact;
pub mod random;

use crate::dag::{
    build_dag, DagAttributes, DagBuild, DagCluster, DagGroup, DagStrategy, GroupTally,
};
use trillion3d_math::vector::vec3::point;
use trillion3d_math::vector::vecn::{length, sub};
use trillion3d_page_codec::cut::reach::Balls;

/// A mesh's positions and its triangles' corners, as every shape of this module makes them.
pub type Mesh = (Vec<f32>, Vec<u32>);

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
pub fn grid(n: usize) -> Mesh {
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

/// A tile of one bumped surface, `n` quads a side and `size` metres wide from `x0` along x, its
/// heights read where its vertices lie: two tiles side by side meet along one row of vertices, bit
/// for bit, as the far field's terrain tiles do.
pub fn tile(n: usize, size: f32, x0: f32) -> Mesh {
    let w = n + 1;
    let mut positions = Vec::with_capacity(w * w * 3);
    for y in 0..w {
        for x in 0..w {
            let (u, v) = (x0 + x as f32 * size / n as f32, y as f32 * size / n as f32);
            positions.extend([u, (u * 1.3).sin() * (v * 0.7).cos() * size * 0.05, v]);
        }
    }
    let indices = grid_indices(n, n, |x, y| (y * w + x) as u32);
    (positions, indices)
}

/// The positions, as bits, of the corners of `indices` over `positions` that lie on the line `x`.
pub fn on_line(positions: &[f32], indices: &[u32], x: f32) -> std::collections::BTreeSet<[u32; 3]> {
    (indices.iter())
        .map(|&v| [0, 1, 2].map(|k| positions[v as usize * 3 + k].to_bits()))
        .filter(|bits| f32::from_bits(bits[0]) == x)
        .collect()
}

/// Two tiles of `n` quads a side, `size` metres wide, side by side (`tile`): the west one from 0,
/// the east one from `size`, and the row of vertices they meet along on the line `size`
/// (`on_line`) — its `n + 1` vertices, the same in both, bit for bit.
pub fn two_tiles(n: usize, size: f32) -> (Mesh, Mesh, std::collections::BTreeSet<[u32; 3]>) {
    let (west, east) = (tile(n, size, 0.0), tile(n, size, size));
    let row = on_line(&west.0, &west.1, size);
    assert_eq!(row.len(), n + 1, "the source's row");
    assert_eq!(
        on_line(&east.0, &east.1, size),
        row,
        "the tiles meet along one row"
    );
    (west, east, row)
}

/// A closed sphere of `rings × rings` quads, radius `radius`, as the pebbles' (`geometry.sphere`):
/// each ring's first and last vertex apart by a rounding, its bottom pole's copies too. Its quads
/// are the grid's (`grid_indices`), a ring along the grid's `x`, a column along its `y`.
pub fn sphere(rings: usize, radius: f32) -> Mesh {
    let mut positions = Vec::new();
    for y in 0..=rings {
        let v = y as f32 / rings as f32 * std::f32::consts::PI;
        for x in 0..=rings {
            let u = x as f32 / rings as f32 * std::f32::consts::TAU;
            positions.extend([
                radius * v.sin() * u.cos(),
                radius * v.cos(),
                radius * v.sin() * u.sin(),
            ]);
        }
    }
    let row = rings + 1;
    let indices = grid_indices(rings, rings, |ring, column| (ring * row + column) as u32);
    (positions, indices)
}

/// A grid rolled onto a cylinder of radius 8: a smooth curved surface.
pub fn cylinder(n: usize) -> Mesh {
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

/// How many times a vertex of the pages `pages` (their bytes), at the position its page decodes it
/// to, lies outside where `balls` say the GPU's blend may put it: the ball of a joint that moves it
/// — a weight that is not zero, as the blend reads it —, a joint they give no ball, or, for a
/// vertex whose weights a GPU may flush to a total of zero — none of them normal —, the box of
/// those the blend leaves where they lie (`still`): what every reach of a skin is held to.
pub fn outside_balls<'p>(pages: impl IntoIterator<Item = &'p [u8]>, balls: &Balls) -> usize {
    let mut count = 0;
    for bytes in pages {
        let page = trillion3d_page_codec::decode(bytes, 1 << 24).expect("decode");
        let positions = page.attribute(0).expect("positions");
        let joints = page.attribute(12).expect("joints");
        let weights = page.attribute(13).expect("weights");
        let influences = joints.len() / page.vertex_count;
        for v in 0..page.vertex_count {
            let p = point(positions, v as u32);
            let own = v * influences..(v + 1) * influences;
            for k in own.clone() {
                let ball = balls.joints.get(joints[k] as usize);
                let held = ball.is_some_and(|b| holds(b, p));
                count += usize::from(weights[k] != 0.0 && !held);
            }
            let still = !weights[own].iter().any(|w| w.is_normal());
            count += usize::from(still && !balls.still.is_some_and(|b| boxed(&b, p)));
        }
    }
    count
}

/// Whether ball `b` holds point `p`: its distance to the centre measured as `point_sphere`
/// measures a radius.
fn holds(b: &[f64; 4], p: [f64; 3]) -> bool {
    length(sub(p, [b[0], b[1], b[2]])) <= b[3]
}

/// Whether box `b`, `lo.xyz, hi.xyz`, holds point `p`.
fn boxed(b: &[f32; 6], p: [f64; 3]) -> bool {
    (0..3).all(|k| f64::from(b[k]) <= p[k] && p[k] <= f64::from(b[k + 3]))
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
