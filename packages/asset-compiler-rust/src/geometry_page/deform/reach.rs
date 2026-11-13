//! How far a deformed primitive can move, as the compiler writes it: the measure itself is the
//! shared codec's (`trillion3d_page_codec::cut::reach`), which the run-time cut runs too.
use trillion3d_page_codec::cut::reach::{moved_joints, target_radius};
use trillion3d_page_codec::encode::deformation::Deformation;

/// What the runtime inflates a deformed cluster's bounds by: for each joint the ball of the
/// vertices it moves as the pages decode them, `[x, y, z, radius]` (`balls`, the codec's
/// `drawn_balls`), and each target's largest displacement; a soft body names its simulation's
/// vertices instead (`softVertices`, `moved_joints`) and no ball; `null` on a primitive that does
/// not deform.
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
