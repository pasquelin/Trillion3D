//! The ragdoll as the scene tables carry it (`RagdollAsset`): a capsule and a joint a part, in its
//! bone's frame at rest, its scale left out, its mass (`mass.rs`), and its bone's rank and name.
//! A limb's capsule runs along its bone (an upper arm, a forearm, a thigh, a shank, a creature's
//! tail, wing and leg parts), a trunk part's across the body (a pelvis, a spine, a chest), any
//! other's as `capsule.rs` finds it, a foot's resting on its sole; each joint's range its part's
//! role's, a creature's limb's by the hinge its geometry tells (`hinges.rs`). A part holding no
//! vertex (a root held for its children) is a sphere centred on its child parts' joints, half as
//! wide as its narrowest child.
//! A joint's swing centres are written where they are not 0 (`planeCentre`, `normalCentre`,
//! `joints.rs`). A twist part kept apart (`bodyForAll`, a bone asked) is held straight on its
//! segment's part above, turning its share of the twist where the segment goes on through it,
//! held fast where only a twist part of its own or a pad hangs from it, or nothing.
use super::super::motion::short;
use super::capsule::{fit, grounded, Capsule, Lead, Scratch, UNTURNED};
use super::hinges::hinges;
use super::joints::{joint, palm, Rest};
use super::mass::masses;
use super::names::Role;
use super::roles::{Body, DOWN, UP};
use super::select::Part;
use super::skinned::Bone;
use crate::compiler::args::{RagdollLaws, RagdollSettings};
use serde_json::{json, Value};
use trillion3d_math::vector::vec3::{cross, unit};
use trillion3d_math::vector::vecn::{length, mean};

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
/// part with no child or several, or a child nearer its bone's origin than `shortest`, metres.
fn toward_child(bones: &[Bone], parts: &[Part], at: usize, shortest: f64) -> Option<[f64; 3]> {
    let mut children = parts.iter().filter(|part| part.parent == Some(at));
    let child = children.next().filter(|_| children.next().is_none())?;
    let bone = &bones[parts[at].bone];
    let offset = bone.local(bones[child.bone].origin);
    (length(offset) >= shortest).then(|| unit(offset)).flatten()
}

/// What sets the capsule's axis of a part of role `role`, `child` the direction toward its one
/// child part, `twist` its twist axis, `left` the body's left, in its bone's frame.
fn lead(role: Role, child: Option<[f64; 3]>, twist: Option<[f64; 3]>, left: [f64; 3]) -> Lead {
    use Role::{Calf, ForeLeg, HindLeg, LowerArm, Tail, Thigh, UpperArm, Wing};
    match (role, twist) {
        (UpperArm | LowerArm | Thigh | Calf | Tail | Wing | ForeLeg | HindLeg, Some(t)) => {
            Lead::Fixed(t)
        }
        (Role::Pelvis | Role::Spine | Role::Chest, _) => Lead::Fixed(left),
        _ => Lead::Bone(child),
    }
}

/// Each part's capsule by the settings `s`, its axis led by `leads`, a foot's (of `roles`) resting
/// on its sole; a part holding no vertex a sphere on its child parts' joints, its radius the share
/// `emptyRadius` of its narrowest child's.
fn capsules(
    bones: &[Bone],
    parts: &[Part],
    (leads, roles): (&[Lead], &[Role]),
    s: &RagdollSettings,
) -> Vec<Capsule> {
    // The numbers and the points a fit reads, held from part to part.
    let (mut scratch, mut local) = (Scratch::default(), Vec::new());
    let fitted: Vec<Option<Capsule>> = (parts.iter().zip(leads).zip(roles))
        .map(|((part, &lead), &role)| {
            let bone = &bones[part.bone];
            local.clear();
            local.extend(part.points.iter().map(|&p| bone.local(p)));
            let capsule = fit(&local, lead, s, &mut scratch)?;
            Some(match role {
                Role::Foot => grounded(capsule, (&local, bone.turned(DOWN)), s, &mut scratch),
                _ => capsule,
            })
        })
        .collect();
    let (min_radius, empty_radius) = (s.laws.min_radius, s.laws.empty_radius);
    (fitted.iter().enumerate())
        .map(|(at, capsule)| {
            capsule.unwrap_or_else(|| {
                let bone = &bones[parts[at].bone];
                let children =
                    (parts.iter().zip(&fitted)).filter(|(part, _)| part.parent == Some(at));
                let joints: Vec<[f64; 3]> = (children.clone())
                    .map(|(part, _)| bone.local(bones[part.bone].origin))
                    .collect();
                let narrowest = (children.filter_map(|(_, c)| c.map(|c| c.radius)))
                    .fold(f64::INFINITY, f64::min);
                let radius = if narrowest.is_finite() {
                    narrowest * empty_radius
                } else {
                    min_radius
                };
                Capsule {
                    center: match joints.is_empty() {
                        true => [0.0; 3],
                        false => mean(joints.iter().copied()),
                    },
                    axis: UNTURNED,
                    radius: radius.max(min_radius),
                    half_height: 0.0,
                }
            })
        })
        .collect()
}

/// Whether part `at` continues its parent part's segment: of its role and side, a role a body has
/// one of a side (a twist part kept apart, a second neck part).
fn continues(parts: &[Part], body: &Body, at: usize) -> bool {
    body.roles[at].single() && parts[at].parent.is_some_and(|p| body.alike(p, at))
}

/// Each part's share of its range — of its bend, side turn and twist — and its segment's first
/// part: a spine or chest part a share of the thoracolumbar range as many as the body has, a neck
/// and a head theirs of the cervical range (`neckShare` of `laws`), the whole to one holding the
/// other; a segment
/// of several parts (a twist part kept apart) its first part's share, its bend and side turn the
/// first part's alone, its twist split evenly between its first part and those the segment goes
/// on through (the body's next segment hangs from them, or from a part of the segment that does),
/// any other held fast — Unreal's mannequin hangs its twist bones beside the segment's next, its
/// correctives and pads under them.
fn shares(parts: &[Part], body: &Body, laws: &RagdollLaws) -> (Vec<[f64; 3]>, Vec<usize>) {
    let (roles, neck) = (&body.roles, laws.neck_share);
    let trunk = roles
        .iter()
        .filter(|r| matches!(r, Role::Spine | Role::Chest))
        .count();
    let role_of = |p: Option<usize>| p.map(|p| roles[p]);
    let headed = (parts.iter().zip(roles))
        .any(|(part, &role)| role == Role::Head && role_of(part.parent) == Some(Role::Neck));
    let continuing: Vec<bool> = (0..parts.len())
        .map(|at| continues(parts, body, at))
        .collect();
    // Whether the segment goes on through each part, children first: a part of the body's next
    // segment hangs from it, or a part of its own segment the segment goes on through.
    let mut through = vec![false; parts.len()];
    for at in (0..parts.len()).rev() {
        let goes_on = match continuing[at] {
            true => through[at],
            false => roles[at] != Role::Other,
        };
        if let Some(p) = parts[at].parent {
            through[p] |= goes_on;
        }
    }
    // Each part's segment's first part, parents first, and how many parts its twist turns through.
    let mut first: Vec<usize> = (0..parts.len()).collect();
    let mut count = vec![0usize; parts.len()];
    for at in 0..parts.len() {
        if let Some(p) = parts[at].parent.filter(|_| continuing[at]) {
            first[at] = first[p];
        }
        if first[at] == at || through[at] {
            count[first[at]] += 1;
        }
    }
    let shares = (0..parts.len()).map(|at| {
        let lead = first[at];
        let necked = role_of(parts[lead].parent) == Some(Role::Neck);
        let whole = match roles[lead] {
            Role::Spine | Role::Chest => [1.0 / trunk as f64; 3],
            Role::Neck if headed => neck,
            Role::Head if necked => neck.map(|n| 1.0 - n),
            _ => [1.0; 3],
        };
        let twist = whole[2] / count[lead] as f64;
        match (lead == at, through[at]) {
            (true, _) => [whole[0], whole[1], twist],
            (false, true) => [0.0, 0.0, twist],
            (false, false) => [0.0; 3],
        }
    });
    (shares.collect(), first)
}

/// The ragdoll the parts make, as the scene tables write it.
pub(super) fn table(bones: &[Bone], parts: &[Part], body: &Body, s: &RagdollSettings) -> Value {
    let (laws, left) = (&s.laws, cross(UP, body.facing));
    let bone = |at: usize| &bones[parts[at].bone];
    let shortest = laws.shortest_bone_share * body.size;
    let child: Vec<Option<[f64; 3]>> = (0..parts.len())
        .map(|at| toward_child(bones, parts, at, shortest))
        .collect();
    // The twist: toward its child's joint, else its vertices' mean, else its capsule's axis.
    let toward: Vec<Option<[f64; 3]>> = (0..parts.len())
        .map(|at| {
            child[at].or_else(|| {
                unit(bone(at).local(parts[at].mean)).filter(|_| !parts[at].points.is_empty())
            })
        })
        .collect();
    let leads: Vec<Lead> = (0..parts.len())
        .map(|at| lead(body.roles[at], child[at], toward[at], bone(at).turned(left)))
        .collect();
    let capsules = capsules(bones, parts, (&leads, &body.roles), s);
    let masses = masses((parts, bones), &capsules, (&body.roles, &body.sides), s);
    let twists: Vec<[f64; 3]> = (0..parts.len())
        .map(|at| bone(at).in_model(toward[at].unwrap_or(capsules[at].axis)))
        .collect();
    let (shares, first) = shares(parts, body, laws);
    let hinges = hinges(bones, parts, body, laws);
    let written = (parts.iter().enumerate()).map(|(at, part)| {
        let bone = bone(at);
        let capsule = &capsules[at];
        let role = body.roles[at];
        let hand = (role == Role::Hand)
            .then(|| palm(&part.points, (part.mean, twists[at]), laws.palm_flatness))
            .flatten();
        let rest = Rest {
            role,
            side: body.sides[at],
            twist: twists[at],
            parent: part.parent.map(|p| twists[p]),
            palm: hand,
            share: shares[at],
            twisting: first[at] != at,
            hinge: hinges[at],
        };
        let joint = joint(&rest, (body.facing, left), laws);
        let mut row = json!({
            "bone": bone.node,
            "parent": part.parent.map_or(-1, |p| p as i64),
            "role": role.name(),
            "side": body.sides[at],
            "center": shorts(capsule.center),
            "rotation": shorts(turning_y_onto(capsule.axis)),
            "radius": short(capsule.radius as f32),
            "halfHeight": short(capsule.half_height as f32),
            "mass": short(masses[at] as f32),
            "joint": {
                "position": shorts([0.0; 3]),
                "twistAxis": shorts(bone.turned(joint.twist)),
                "planeAxis": shorts(bone.turned(joint.plane)),
                "normalHalfCone": short(joint.normal_cone as f32),
                "planeHalfCone": short(joint.plane_cone as f32),
                "twistMin": short(joint.twist_min as f32),
                "twistMax": short(joint.twist_max as f32),
            },
        });
        // A swing centre of 0, the cone about the rest pose, is left out, as the contract reads it.
        for (key, centre) in [
            ("planeCentre", joint.plane_centre),
            ("normalCentre", joint.normal_centre),
        ] {
            if centre.abs() >= NOISE {
                row["joint"][key] = short(centre as f32);
            }
        }
        // Its bone's name, which binds it on any skeleton whatever rank its node takes in a file
        // saved again (Unreal's `BoneName`); a bone its source leaves unnamed binds by its rank.
        if !bone.name.is_empty() {
            row["boneName"] = json!(bone.name);
        }
        row
    });
    json!({ "parts": written.collect::<Vec<_>>() })
}

#[cfg(test)]
mod tests;
