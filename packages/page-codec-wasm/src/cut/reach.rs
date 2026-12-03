//! How far a deformed primitive can move, the one measure of both cuts — the compiler's
//! (`asset-compiler-rust/src/geometry_page/deform/reach.rs`) and the run-time cut's
//! (`geometry-rust/src/runtime.rs`): the rest-pose ball of the vertices each joint moves and the
//! box of those no joint moves, as the pages decode them (`drawn_balls`), and each morph target's
//! largest displacement. The runtime inflates a deformed cluster's bounds by them, so culling never
//! drops a visible deformed cluster, and bounds a posed skin by them (`posedSkinBox`).
use crate::encode::deformation::{deformed_as, Deformation};
use crate::min_ball::point_sphere;
use trillion3d_math::geometry::sphere::farthest;

/// Whether an influence of weight `weight` may move its vertex: a weight that is not zero, the one
/// test the GPU's blend skips an influence by (`deformSkin`, `sdk-browser/src/modules/deformation/
/// deformWgsl.ts`: `if(weight!=0.0)`). A weight the compiler admits is finite and never below zero
/// (`compiler/pages/record/deform.rs`), so it moves its vertex when it is positive. The voxel
/// stage carries a triangle by the joints it weighs by it (`voxel/stage/surface.rs`).
pub fn weighs(weight: f32) -> bool {
    weight != 0.0
}

/// Whether an influence of weight `weight` surely moves its vertex: a normal float. The blend
/// leaves a vertex whose weights total no more than zero where it lies (`deformSkin`:
/// `if(total>0.0)`), and WGSL lets a GPU flush a subnormal weight to zero: a vertex none of whose
/// weights is normal may stay at rest, in no joint's ball (`Balls::still`).
fn surely_weighs(weight: f32) -> bool {
    weight.is_normal()
}

/// Where the GPU's blend may put a skin's vertices, at rest: each joint's ball, and the box of the
/// vertices it may leave where they lie.
#[derive(Debug, Default, PartialEq)]
pub struct Balls {
    /// For each joint up to the highest one that may move a vertex, the ball `[x, y, z, radius]`
    /// of those it may move (`weighs`); zeros for a joint that moves none.
    pub joints: Vec<[f64; 4]>,
    /// The box `lo.xyz, hi.xyz` of the vertices no weight surely moves (`surely_weighs`), none
    /// where every vertex has one.
    pub still: Option<[f32; 6]>,
}

/// The balls of `vertices` (`Balls`) over `positions`: each joint's the smallest of those it moves
/// (`point_sphere`, the one sphere of a vertex set, which sorts its points: the order of
/// `vertices` changes nothing). Vertex `v` reads its joints and weights at row `row(v)` of
/// `joints` and `weights`, `influences` entries a row.
pub fn joint_balls(
    positions: &[f32],
    vertices: impl IntoIterator<Item = u32>,
    row: impl Fn(u32) -> usize,
    (joints, weights, influences): (&[u32], &[f32], usize),
) -> Balls {
    let mut moved: Vec<Vec<u32>> = Vec::new();
    let mut still = None;
    for v in vertices {
        let at = row(v) * influences;
        if !weights[at..at + influences]
            .iter()
            .any(|&w| surely_weighs(w))
        {
            still = Some(grown(still, &positions[v as usize * 3..][..3]));
        }
        for i in at..at + influences {
            if !weighs(weights[i]) {
                continue;
            }
            let j = joints[i] as usize;
            if moved.len() <= j {
                moved.resize(j + 1, Vec::new());
            }
            moved[j].push(v);
        }
    }
    let joints = (moved.iter())
        .map(|vertices| match vertices.is_empty() {
            true => [0.0; 4],
            false => point_sphere(positions, vertices),
        })
        .collect();
    Balls { joints, still }
}

/// The box `lo.xyz, hi.xyz` of box `held` — none for an empty one — and point `p`.
fn grown(held: Option<[f32; 6]>, p: &[f32]) -> [f32; 6] {
    let [x, y, z] = [p[0], p[1], p[2]];
    let [lx, ly, lz, hx, hy, hz] = held.unwrap_or([x, y, z, x, y, z]);
    [
        lx.min(x),
        ly.min(y),
        lz.min(z),
        hx.max(x),
        hy.max(y),
        hz.max(z),
    ]
}

/// The balls of what a primitive's pages decode, the vertices the GPU skins (`Balls`): every
/// vertex a cluster of any level names (`clusters`, each its corners), at the position its pages
/// decode it to (`decoded`, `PageGrid::decoded`), moved by the joints and weights its page gives
/// it — its own row of `d`, or its `origin`'s for a vertex past the source's (`deformed_as`, as
/// `page_deformation` writes it). So every vertex lies in the ball of each joint that moves it, or
/// in the box of those left where they lie, whatever the grid's cell, the skinned weld or a
/// coarser level's solve did to it (`joint_balls`). None for a primitive with no skin, or for a
/// soft body's, whose joints are its simulation's vertices.
pub fn drawn_balls<'c>(
    d: &Deformation,
    clusters: impl IntoIterator<Item = &'c [u32]>,
    decoded: &[f32],
    origin: &[u32],
) -> Balls {
    let Some((joints, weights)) = d.skin.as_ref().filter(|_| d.soft_source.is_none()) else {
        return Balls::default();
    };
    let mut named = vec![false; decoded.len() / 3];
    for &v in clusters.into_iter().flatten() {
        named[v as usize] = true;
    }
    let vertices = (0..named.len() as u32).filter(|&v| named[v as usize]);
    let source = d.vertices();
    let row = |v: u32| deformed_as(v, source, origin) as usize;
    let rows = (&joints[..], &weights[..], d.influences);
    joint_balls(decoded, vertices, row, rows)
}

/// The joints up to the highest one an influence of `joints` and `weights` moves (`weighs`): as
/// many as `joint_balls` gives balls over every row, counted without measuring them — a soft
/// body's, whose joints are its simulation's vertices.
pub fn moved_joints(joints: &[u32], weights: &[f32]) -> usize {
    (joints.iter().zip(weights))
        .filter(|&(_, &weight)| weighs(weight))
        .map(|(&joint, _)| joint as usize + 1)
        .max()
        .unwrap_or(0)
}

/// A morph target's largest displacement: the longest of its `offsets`, three floats a vertex.
pub fn target_radius(offsets: &[f32]) -> f64 {
    let displacements = offsets.as_chunks::<3>().0.iter();
    farthest([0.0; 3], displacements.map(|d| (d.map(f64::from), 0.0)))
}

#[cfg(test)]
mod tests {
    use super::{joint_balls, moved_joints};

    /// Three vertices, the last far from the others.
    const POSITIONS: [f32; 9] = [0.0, 0.0, 0.0, 2.0, 0.0, 0.0, 9.0, 9.0, 9.0];
    /// Two rows of two influences: joint 1 at full weight and joint 3 at none; joint 1 at full
    /// weight and joint 0 at `-0`.
    const JOINTS: [u32; 4] = [1, 3, 1, 0];
    const WEIGHTS: [f32; 4] = [1.0, 0.0, 1.0, -0.0];

    // Behaviour: a joint moves a vertex where its weight is not zero — `-0` moves none —, as the
    // GPU's blend reads it; the balls stop at the highest joint that moves a vertex measured, a
    // joint below it moving none gives zeros; a vertex lies where it is and reads the row `row`
    // names it.
    #[test]
    fn a_ball_holds_the_vertices_its_joint_moves_by_their_rows() {
        let rows: (&[u32], &[f32], usize) = (&JOINTS, &WEIGHTS, 2);
        let balls = joint_balls(&POSITIONS, [0, 1], |v| v as usize, rows);
        assert_eq!(balls.joints, [[0.0; 4], [1.0, 0.0, 0.0, 1.0]]);
        // Vertex 2, past the rows, reads row 0: joint 1 moves it where it lies.
        let balls = joint_balls(&POSITIONS, [2], |_| 0, rows);
        assert_eq!(balls.joints, [[0.0; 4], [9.0, 9.0, 9.0, 0.0]]);
        assert_eq!(balls.still, None, "every vertex has a weight");
        assert_eq!(moved_joints(&JOINTS, &WEIGHTS), 2);
    }

    // Behaviour: a vertex whose weights are all zero stays where it lies (the blend's
    // `total>0.0`), so is one whose weights a GPU may flush to zero, subnormal: the box of such
    // vertices holds them, a vertex with a normal weight left out of it; and the subnormal weight
    // may still move its vertex, which its joint's ball holds.
    #[test]
    fn the_still_box_holds_every_vertex_no_weight_surely_moves() {
        let subnormal = f32::MIN_POSITIVE / 2.0;
        let joints = [2, 0, 1, 2, 1, 0];
        let weights = [0.0, -0.0, subnormal, 0.0, 0.5, 0.0];
        let rows: (&[u32], &[f32], usize) = (&joints, &weights, 2);
        let balls = joint_balls(&POSITIONS, [0, 1, 2], |v| v as usize, rows);
        assert_eq!(balls.still, Some([0.0, 0.0, 0.0, 2.0, 0.0, 0.0]));
        // Joint 1 may move vertices 1 and 2: its ball holds both; joint 0 moves none.
        let [x, y, z, r] = balls.joints[1];
        for p in [[2.0, 0.0, 0.0], [9.0, 9.0, 9.0]] {
            assert!((p[0] - x).hypot(p[1] - y).hypot(p[2] - z) <= r, "{p:?}");
        }
        assert_eq!((balls.joints.len(), balls.joints[0]), (2, [0.0; 4]));
    }
}
