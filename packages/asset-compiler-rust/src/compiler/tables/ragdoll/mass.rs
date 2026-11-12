//! Each part's mass, in kilograms. A human body — one whose parts the fit gave human roles — `h`
//! metres tall weighs `mass × h³ / 1.8³` (75 kg at 1.8 m by default), its height read from its
//! skeleton, never from its skin (`height`): so a hat, hair or a prop held, whose vertices the
//! head or the hand holds, never makes it taller nor heavier. It is shared by its segments
//! as a human's is (Winter, *Biomechanics and Motor Control of Human Movement*, 2009, table 4.1,
//! after Dempster 1955): head and neck 8.1 %, trunk 49.7 %, upper arm 2.8 %, forearm 1.6 %, hand
//! 0.6 %, thigh 10 %, shank 4.65 %, foot 1.45 %; a segment's share split by volume between its
//! parts (the trunk's pelvis, spine and chest parts). A limb's segment the body lacks — a hand or
//! a foot merged by its size into the forearm or the shank — gives its share to the segment above
//! it on its limb and side, which holds its vertices; the shares of the segments still missing
//! are spread over those it has. Its `other` parts weigh their capsules' volume at the body's mean
//! density. So a helmet or a backpack never makes a head or a chest heavy. Any other body — a
//! dog, a snake — weighs its capsules' volume at a human's density, `mass / 0.075 m³` (1000 kg/m³
//! by default, as Unreal weighs a body by its volume at its material's density): never a mass
//! from its height alone.
use super::capsule::Capsule;
use super::names::Role;
use super::select::Part;
use trillion3d_math::vector::vecn::{length, mean, sub};

/// The height, in metres, the job's `mass` is the mass of.
const REFERENCE_HEIGHT: f64 = 1.8;
/// Where a human's shoulder joint stands, a share of the height (Drillis and Contini 1966, after
/// Winter's *Biomechanics and Motor Control of Human Movement*, 2009, fig. 4.1).
const SHOULDER: f64 = 0.818;
/// Where a leg's joints stand, a share of the height, the lowest first (Drillis and Contini, as
/// `SHOULDER`): the ankle, the foot's joint; the knee, the shank's; the hip, the thigh's.
const LEG: [(Role, f64); 3] = [
    (Role::Foot, 0.039),
    (Role::Calf, 0.285),
    (Role::Thigh, 0.530),
];
/// The volume, in cubic metres, of a human of the job's `mass` at a human's density.
const HUMAN_VOLUME: f64 = 0.075;
/// Each human segment's share of the body's mass, by its rank (`segment`): Winter's table 4.1.
const SHARES: [f64; 8] = [0.497, 0.081, 0.028, 0.016, 0.006, 0.1, 0.0465, 0.0145];

/// The human segment a part of role `role` is of, by its rank in `SHARES`: the trunk, the head
/// and neck, the upper arm, the forearm, the hand, the thigh, the shank, the foot.
fn segment(role: Role) -> Option<u8> {
    match role {
        Role::Pelvis | Role::Spine | Role::Chest => Some(0),
        Role::Neck | Role::Head => Some(1),
        Role::UpperArm => Some(2),
        Role::LowerArm => Some(3),
        Role::Hand => Some(4),
        Role::Thigh => Some(5),
        Role::Calf => Some(6),
        Role::Foot => Some(7),
        Role::Other => None,
    }
}

/// The last segment of the limb segment `k` lies on — an arm's hand, a leg's foot —, `k` itself
/// off a limb.
fn limb_end(k: u8) -> u8 {
    match k {
        2..=4 => 4,
        5..=7 => 7,
        _ => k,
    }
}

/// The height of the human body whose `parts` of roles `roles` have their joints at `joints`, in
/// the model: the span from its shoulders' joints — its upper arms', each segment's first part's —
/// to its ankles', else its knees' or its hips' where its feet or its shanks joined the segment
/// above, each side's mean taken, over the share of a human's height between them; whatever its
/// rest pose, a T- or an A-pose, standing or lying. `REFERENCE_HEIGHT` for a body lacking them.
fn height(parts: &[Part], joints: &[[f64; 3]], roles: &[Role]) -> f64 {
    // The mean joint of the segments of role `role`, each at its first part.
    let joint = |role: Role| {
        let first = |at: &usize| parts[*at].parent.is_none_or(|p| roles[p] != role);
        let found: Vec<[f64; 3]> = (0..parts.len())
            .filter(|&at| roles[at] == role)
            .filter(first)
            .map(|at| joints[at])
            .collect();
        (!found.is_empty()).then(|| mean(found.iter().copied()))
    };
    let low = LEG.iter().find_map(|&(role, share)| Some((joint(role)?, share)));
    let span = joint(Role::UpperArm).zip(low);
    let h = span.map_or(0.0, |(top, (low, share))| {
        length(sub(top, low)) / (SHOULDER - share)
    });
    if h > 0.0 {
        h
    } else {
        REFERENCE_HEIGHT
    }
}

/// Each part's mass: `parts` with their joints `joints` in the model, their `capsules`, `roles`
/// and `sides`, the job's `mass`.
pub(super) fn masses(
    (parts, joints): (&[Part], &[[f64; 3]]),
    capsules: &[Capsule],
    (roles, sides): (&[Role], &[i8]),
    mass: f64,
) -> Vec<f64> {
    let volumes: Vec<f64> = capsules.iter().map(Capsule::volume).collect();
    let total: f64 = volumes.iter().sum();
    if roles.iter().all(|&r| r == Role::Other) {
        return volumes.iter().map(|v| v * mass / HUMAN_VOLUME).collect();
    }
    let h = height(parts, joints, roles);
    let body = mass * (h * h * h) / (REFERENCE_HEIGHT * REFERENCE_HEIGHT * REFERENCE_HEIGHT);
    let density = body / total;
    // Each segment — by its rank and side —, its share and the volume of its parts.
    let key = |at: usize| segment(roles[at]).map(|k| (k, sides[at]));
    let mut segments: Vec<((u8, i8), f64, f64)> = Vec::new();
    for (at, &volume) in volumes.iter().enumerate() {
        let Some(k) = key(at) else {
            continue;
        };
        match segments.iter_mut().find(|s| s.0 == k) {
            Some(s) => s.2 += volume,
            None => segments.push((k, SHARES[usize::from(k.0)], volume)),
        }
    }
    // The segments below each on its limb and side that the body lacks: their shares its own.
    for at in 0..segments.len() {
        let ((k, side), ..) = segments[at];
        let mut below = k + 1;
        while below <= limb_end(k) && !segments.iter().any(|s| s.0 == (below, side)) {
            segments[at].1 += SHARES[usize::from(below)];
            below += 1;
        }
    }
    let others: f64 = (volumes.iter().enumerate())
        .filter(|&(at, _)| key(at).is_none())
        .map(|(_, volume)| volume * density)
        .sum();
    let shares: f64 = segments.iter().map(|s| s.1).sum();
    (volumes.iter().enumerate())
        .map(|(at, &volume)| match key(at) {
            None => volume * density,
            Some(k) => {
                let held = segments.iter().find(|s| s.0 == k).copied();
                let (_, share, whole) = held.unwrap_or_default();
                (body - others) * share / shares * volume / whole
            }
        })
        .collect()
}

#[cfg(test)]
mod tests;
