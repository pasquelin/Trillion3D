//! The ragdoll as the scene tables carry it (`RagdollAsset`): a capsule and a joint a part, in its
//! bone's frame at rest, its scale left out, its mass, and its bone's rank and name.
//!
//! Masses: a body of height `h` — its vertices' extent along the model's up — weighs
//! `mass × (h / 1.8)³` kilograms (75 kg at 1.8 m by default, a mass growing with the cube of
//! the size), shared by its parts in proportion to their capsules' volumes: one density for the
//! whole body, as Unreal weighs a body by its volume at its material's density (1 g/cm³ by
//! default), that density the one that gives the body its mass.
use super::super::motion::short;
use super::capsule::{fit, Capsule, MIN_RADIUS};
use super::joints::joint;
use super::roles::{centre, Body, UP};
use super::select::Part;
use super::skinned::Bone;
use crate::compiler::args::RagdollSettings;
use serde_json::{json, Value};
use trillion3d_math::vector::vec3::{cross, unit};
use trillion3d_math::vector::vecn::length;

/// The height, in metres, the job's `mass` is the mass of.
const REFERENCE_HEIGHT: f64 = 1.8;
/// The shortest bone, in metres, whose direction a capsule or a joint follows.
const SHORTEST_BONE: f64 = 0.01;

/// A vector's component under which it is written 0: the rounding a turn leaves on an axis.
const NOISE: f64 = 1e-9;

/// A vector as the tables write it: each component the shortest decimal of its `f32`, 0 under
/// `NOISE`.
fn shorts<const N: usize>(values: [f64; N]) -> Value {
    let written = values.map(|v| if v.abs() < NOISE { 0.0 } else { v });
    Value::Array(written.iter().map(|&v| short(v as f32)).collect())
}

/// The unit quaternion `(x, y, z, w)` turning `+y` onto the unit `axis`, the shortest arc.
fn turning_y_onto(axis: [f64; 3]) -> [f64; 4] {
    let [x, y, z] = axis;
    if y < -1.0 + 1e-12 {
        return [1.0, 0.0, 0.0, 0.0];
    }
    let q = [z, 0.0, -x, 1.0 + y];
    let norm = q.iter().map(|v| v * v).sum::<f64>().sqrt();
    q.map(|v| v / norm)
}

/// The direction, in its bone's frame, from part `at`'s bone to its one child part's, none for a
/// part with no child or several, or a child at its bone's origin.
fn toward_child(bones: &[Bone], parts: &[Part], at: usize) -> Option<[f64; 3]> {
    let mut children = parts.iter().filter(|part| part.parent == Some(at));
    let child = children.next().filter(|_| children.next().is_none())?;
    let bone = &bones[parts[at].bone];
    let offset = bone.local(bones[child.bone].origin);
    (length(offset) >= SHORTEST_BONE)
        .then(|| unit(offset))
        .flatten()
}

/// Each part's capsule; a part holding no vertex (a root held for its children) a sphere at its
/// bone's origin, half as wide as its narrowest child.
fn capsules(bones: &[Bone], parts: &[Part], share: f64) -> Vec<Capsule> {
    let fitted: Vec<Option<Capsule>> = (parts.iter().enumerate())
        .map(|(at, part)| {
            let bone = &bones[part.bone];
            let local: Vec<[f64; 3]> = part.points.iter().map(|&p| bone.local(p)).collect();
            fit(&local, toward_child(bones, parts, at), share)
        })
        .collect();
    (fitted.iter().enumerate())
        .map(|(at, capsule)| {
            capsule.unwrap_or_else(|| {
                let narrowest = (parts.iter().zip(&fitted))
                    .filter(|(part, _)| part.parent == Some(at))
                    .filter_map(|(_, c)| c.map(|c| c.radius))
                    .fold(f64::INFINITY, f64::min);
                let radius = if narrowest.is_finite() {
                    narrowest / 2.0
                } else {
                    MIN_RADIUS
                };
                Capsule {
                    center: [0.0; 3],
                    axis: [0.0, 1.0, 0.0],
                    radius: radius.max(MIN_RADIUS),
                    half_height: 0.0,
                }
            })
        })
        .collect()
}

/// Each part's mass, in kilograms: the body's (`mass × (h / 1.8)³`) shared by volume.
fn masses(parts: &[Part], capsules: &[Capsule], mass: f64) -> Vec<f64> {
    let heights = parts
        .iter()
        .flat_map(|part| part.points.iter().map(|p| p[1]));
    let (low, high) = heights.fold((f64::INFINITY, f64::NEG_INFINITY), |(l, h), y| {
        (l.min(y), h.max(y))
    });
    let height = if high > low {
        high - low
    } else {
        REFERENCE_HEIGHT
    };
    let body = mass * (height / REFERENCE_HEIGHT).powi(3);
    let volume: f64 = capsules.iter().map(Capsule::volume).sum();
    capsules
        .iter()
        .map(|c| body * c.volume() / volume)
        .collect()
}

/// The ragdoll the parts make, as the scene tables write it.
pub(super) fn table(bones: &[Bone], parts: &[Part], body: &Body, s: &RagdollSettings) -> Value {
    let capsules = capsules(bones, parts, s.radius_percentile);
    let masses = masses(parts, &capsules, s.mass);
    let left = cross(UP, body.facing);
    let written = (parts.iter().enumerate()).map(|(at, part)| {
        let bone = &bones[part.bone];
        let capsule = &capsules[at];
        // The twist: toward its child's joint, else its vertices' mean, else its capsule's axis.
        let toward = toward_child(bones, parts, at)
            .or_else(|| unit(bone.local(centre(bones, part))).filter(|_| !part.points.is_empty()))
            .unwrap_or(capsule.axis);
        let frame = (bone.turned(body.facing), bone.turned(left));
        let joint = joint(body.roles[at], part.parent.is_none(), toward, frame);
        let mut row = json!({
            "bone": bone.node,
            "parent": part.parent.map_or(-1, |p| p as i64),
            "role": body.roles[at].name(),
            "side": body.sides[at],
            "center": shorts(capsule.center),
            "rotation": shorts(turning_y_onto(capsule.axis)),
            "radius": short(capsule.radius as f32),
            "halfHeight": short(capsule.half_height as f32),
            "mass": short(masses[at] as f32),
            "joint": {
                "position": shorts([0.0; 3]),
                "twistAxis": shorts(joint.twist),
                "planeAxis": shorts(joint.plane),
                "normalHalfCone": short(joint.normal_cone as f32),
                "planeHalfCone": short(joint.plane_cone as f32),
                "twistMin": short((0.0 - joint.twist_limit) as f32),
                "twistMax": short(joint.twist_limit as f32),
            },
        });
        // Its bone's name, which binds it on any skeleton whatever rank its node takes in a file
        // saved again (Unreal's `BoneName`); a bone its source leaves unnamed binds by its rank.
        if !bone.name.is_empty() {
            row["boneName"] = json!(bone.name);
        }
        row
    });
    json!({ "parts": written.collect::<Vec<_>>() })
}
