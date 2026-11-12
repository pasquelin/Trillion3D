//! Each bone's frame at rest as the runtime builds it (`ragdollSkeleton.ts` `restFrames`,
//! `ragdollFrames.ts` `compose`, as Unreal's `FTransform` composes): from the highest node above
//! it down, each node's position, turn and scale — a `matrix` decomposed as the runtime's
//! `decomposeMatrix4`, its first scale negative when the matrix mirrors —; a child's position
//! scaled by its parent's scale then turned by its parent's turn, the scales multiplied, the
//! turns multiplied, a scale never entering a turn. A bone mirrored by a scale of `(-1, 1, 1)`
//! (a right side mirrored in 3ds Max or Maya) keeps its turn: its capsule stands where the runtime
//! puts it, where axes taken from its world matrix would turn it half a turn about its y. Only the
//! skeleton's nodes and the nodes above them are composed, each once, whatever else the scene
//! holds.
use super::*;
use crate::compiler::source::node_transform::{declared_trs, local_matrix};
use trillion3d_math::matrix::linear::decompose_trs;
use trillion3d_math::vector::vec3::cross;
use trillion3d_math::vector::vecn::{add, scale};

/// A position, a unit quaternion `(x, y, z, w)` and a scale.
type Pose = ([f64; 3], [f64; 4], [f64; 3]);

/// A node's origin and unit axes at rest, in the model.
pub(super) type Frame = ([f64; 3], [[f64; 3]; 3]);

/// The pose of no turn, scale 1, at the origin.
const IDENTITY: Pose = ([0.0; 3], [0.0, 0.0, 0.0, 1.0], [1.0; 3]);

/// The Hamilton product `a · b`: `b` turned, then `a`.
fn multiply(a: [f64; 4], b: [f64; 4]) -> [f64; 4] {
    let ([ax, ay, az, aw], [bx, by, bz, bw]) = (a, b);
    [
        aw * bx + ax * bw + ay * bz - az * by,
        aw * by - ax * bz + ay * bw + az * bx,
        aw * bz + ax * by - ay * bx + az * bw,
        aw * bw - ax * bx - ay * by - az * bz,
    ]
}

/// `v` turned by the unit quaternion `q`.
fn rotate(q: [f64; 4], v: [f64; 3]) -> [f64; 3] {
    let u = [q[0], q[1], q[2]];
    let t = scale(cross(u, v), 2.0);
    add(add(v, scale(t, q[3])), cross(u, t))
}

/// A node's own pose: its fields, or its `matrix` decomposed; a matrix no position, turn and scale
/// make — of no scale on an axis, or sheared — keeps its position, unturned.
fn local_pose(node: &Value) -> Result<Pose> {
    if node.get("matrix").is_none() {
        return declared_trs(node);
    }
    let m = local_matrix(node)?;
    let held = ([m[12], m[13], m[14]], IDENTITY.1, IDENTITY.2);
    Ok(decompose_trs(&m).unwrap_or(held))
}

/// `local` placed in `parent`, as the runtime's `compose`.
fn compose((p, q, s): Pose, (lp, lq, ls): Pose) -> Pose {
    let moved = rotate(q, std::array::from_fn(|e| s[e] * lp[e]));
    (
        add(p, moved),
        multiply(q, lq),
        std::array::from_fn(|e| s[e] * ls[e]),
    )
}

/// The frame at rest of each node of `wanted`, `parents` giving each node's parent node: those
/// nodes and the nodes above them composed, each once, from the highest down.
pub(super) fn rest_frames(
    nodes: &[Value],
    parents: &[Option<usize>],
    wanted: &[usize],
) -> Result<Vec<Frame>> {
    let mut posed: BTreeMap<usize, Pose> = BTreeMap::new();
    let mut path = Vec::new();
    for &node in wanted {
        // The node and the nodes above it not yet composed, the nearest first.
        let mut at = Some(node);
        while let Some(k) = at.filter(|k| !posed.contains_key(k)) {
            path.push(k);
            at = parents[k];
        }
        let mut pose = at.map_or(IDENTITY, |k| posed[&k]);
        while let Some(k) = path.pop() {
            pose = compose(pose, local_pose(&nodes[k])?);
            posed.insert(k, pose);
        }
    }
    let frame = |(origin, turn, _): Pose| {
        let axes = [[1.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, 1.0]].map(|e| rotate(turn, e));
        (origin, axes)
    };
    Ok(wanted.iter().map(|node| frame(posed[node])).collect())
}
