//! How far a deformed primitive can move, as the compiler writes it: the measure itself is the
//! shared codec's (`trillion3d_page_codec::cut::reach`), which the run-time cut runs too.
use serde_json::{json, Value};
use trillion3d_page_codec::cut::reach::{moved_joints, target_radius, Balls};
use trillion3d_page_codec::encode::deformation::Deformation;

/// What the runtime inflates a deformed cluster's bounds by: for each joint the ball of the
/// vertices it moves as the pages decode them, `[x, y, z, radius]` (`balls`, the codec's
/// `drawn_balls`), and each target's largest displacement; a soft body names its simulation's
/// vertices instead (`softVertices`, `moved_joints`) and no ball; `null` on a primitive that does
/// not deform. A skin that is not a soft body's also says the box `lo.xyz, hi.xyz` of the vertices
/// no joint moves, which the blend leaves where they lie (`still`), `[]` for none: eleven bytes
/// where every vertex has a weight, a record without it bounding no posed skin (`posedSkinBox`).
pub fn reach(d: &Deformation, balls: &Balls) -> Value {
    if d.skin.is_none() && d.targets.is_empty() {
        return Value::Null;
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
    let joints = balls.joints.concat();
    let mut reach = json!({"joints": joints, "targets": targets, "softVertices": soft});
    if let Some(kind) = d.soft_source {
        // The kind the runtime draws by: a cloth is a sheet, seen from both sides.
        reach["softKind"] = json!(kind);
    } else if d.skin.is_some() {
        reach["still"] = json!(balls.still.map(Vec::from).unwrap_or_default());
    }
    reach
}
