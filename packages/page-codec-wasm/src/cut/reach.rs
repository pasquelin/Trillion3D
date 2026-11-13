//! How far a deformed primitive can move, the one measure of both cuts — the compiler's
//! (`asset-compiler-rust/src/geometry_page/deform/reach.rs`) and the run-time cut's
//! (`geometry-rust/src/runtime.rs`): the rest-pose ball of the vertices each joint moves, as the
//! pages decode them (`drawn_balls`), and each morph target's largest displacement. The runtime
//! inflates a deformed cluster's bounds by them, so culling never drops a visible deformed cluster.
use crate::encode::deformation::{deformed_as, Deformation};
use crate::min_ball::point_sphere;
use trillion3d_math::geometry::sphere::farthest;

/// Whether an influence of weight `weight` moves its vertex: a weight that is not zero, the one
/// test the GPU's blend skips an influence by (`deformSkin`, `sdk-browser/src/deformation/
/// deformWgsl.ts`: `if(weight!=0.0)`). A weight the compiler admits is finite and never below zero
/// (`compiler/pages/record/deform.rs`), so it moves its vertex when it is positive.
fn weighs(weight: f32) -> bool {
    weight != 0.0
}

/// For each joint up to the highest one that moves one of `vertices`, the smallest ball
/// `[x, y, z, radius]` of the `positions` of those it moves (`weighs`; `point_sphere`, the one
/// sphere of a vertex set, which sorts its points: the order of `vertices` changes nothing); a
/// joint that moves none gives zeros. Vertex `v` reads its joints and weights at row `row(v)` of
/// `joints` and `weights`, `influences` entries a row.
pub fn joint_balls(
    positions: &[f32],
    vertices: impl IntoIterator<Item = u32>,
    row: impl Fn(u32) -> usize,
    (joints, weights, influences): (&[u32], &[f32], usize),
) -> Vec<[f64; 4]> {
    let mut moved: Vec<Vec<u32>> = Vec::new();
    for v in vertices {
        let at = row(v) * influences;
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
    moved
        .iter()
        .map(|vertices| match vertices.is_empty() {
            true => [0.0; 4],
            false => point_sphere(positions, vertices),
        })
        .collect()
}

/// Each joint's ball over what a primitive's pages decode, the vertices the GPU skins: every
/// vertex a cluster of any level names (`clusters`, each its corners), at the position its pages
/// decode it to (`decoded`, `PageGrid::decoded`), moved by the joints and weights its page gives
/// it — its own row of `d`, or its `origin`'s for a vertex past the source's (`deformed_as`, as
/// `page_deformation` writes it). So every vertex a joint moves lies in its ball whatever the
/// grid's cell, the skinned weld or a coarser level's solve did to it (`joint_balls`). None for a
/// primitive with no skin, or for a soft body's, whose joints are its simulation's vertices.
pub fn drawn_balls<'c>(
    d: &Deformation,
    clusters: impl IntoIterator<Item = &'c [u32]>,
    decoded: &[f32],
    origin: &[u32],
) -> Vec<[f64; 4]> {
    let Some((joints, weights)) = d.skin.as_ref().filter(|_| d.soft_source.is_none()) else {
        return Vec::new();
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
        assert_eq!(balls, [[0.0; 4], [1.0, 0.0, 0.0, 1.0]]);
        // Vertex 2, past the rows, reads row 0: joint 1 moves it where it lies.
        let balls = joint_balls(&POSITIONS, [2], |_| 0, rows);
        assert_eq!(balls, [[0.0; 4], [9.0, 9.0, 9.0, 0.0]]);
        assert_eq!(moved_joints(&JOINTS, &WEIGHTS), 2);
    }
}
