//! How far a deformed primitive can move, as the compiler writes it: the measure itself is the
//! shared codec's (`trillion3d_page_codec::reach`), which the run-time cut runs too.
use crate::dag::DagCluster;
use trillion3d_page_codec::cut::reach::{joint_balls, moved_joints, target_radius};
use trillion3d_page_codec::encode::deformation::{deformed_as, Deformation};

/// Each joint's ball over what the primitive's pages decode, the vertices the GPU skins: every
/// vertex a cluster of any level names (`clusters`), at the position its pages decode it to
/// (`decoded`, `PageGrid::decoded`), moved by the joints and weights its page gives it — its own
/// row of `d`, or its `origin`'s for a vertex past the source's (`deformed_as`, as
/// `encode::deformation::page_deformation` writes it). So every vertex a joint moves lies in its
/// ball whatever the grid's cell, the skinned weld or a coarser level's solve did to it
/// (`joint_balls`). None for a primitive with no skin, or for a soft body's, whose joints are its
/// simulation's vertices.
pub fn drawn_balls(
    d: &Deformation,
    clusters: &[DagCluster],
    decoded: &[f32],
    origin: &[u32],
) -> Vec<[f64; 4]> {
    let Some((joints, weights)) = d.skin.as_ref().filter(|_| d.soft_source.is_none()) else {
        return Vec::new();
    };
    let mut named = vec![false; decoded.len() / 3];
    for &v in clusters.iter().flat_map(|cluster| &cluster.indices) {
        named[v as usize] = true;
    }
    let vertices = (0..named.len() as u32).filter(|&v| named[v as usize]);
    let source = d.vertices();
    let row = |v: u32| deformed_as(v, source, origin) as usize;
    let rows = (&joints[..], &weights[..], d.influences);
    joint_balls(decoded, vertices, row, rows)
}

/// What the runtime inflates a deformed cluster's bounds by: for each joint the ball of the
/// vertices it moves as the pages decode them, `[x, y, z, radius]` (`balls`, `drawn_balls`), and
/// each target's largest displacement; a soft body names its simulation's vertices instead
/// (`softVertices`, `moved_joints`) and no ball; `null` on a primitive that does not deform.
pub fn reach(d: &Deformation, balls: &[[f64; 4]]) -> serde_json::Value {
    if d.skin.is_none() && d.targets.is_empty() {
        return serde_json::Value::Null;
    }
    let targets: Vec<f64> = d
        .targets
        .iter()
        .map(|t| target_radius(&t.position))
        .collect();
    let soft = match (&d.skin, d.soft_source) {
        (Some((joints, weights)), Some(_)) => moved_joints(joints, weights),
        _ => 0,
    };
    let mut reach = serde_json::json!({"joints": balls.concat(), "targets": targets, "softVertices": soft});
    // The kind the runtime draws by: a cloth is a sheet, seen from both sides.
    if let Some(kind) = d.soft_source {
        reach["softKind"] = serde_json::json!(kind);
    }
    reach
}
