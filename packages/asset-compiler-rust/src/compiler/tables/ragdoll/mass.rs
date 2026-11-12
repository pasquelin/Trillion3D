//! Each part's mass, in kilograms. A human body — one whose parts the fit gave human roles — `h`
//! metres tall (its human parts' vertices' extent along the model's up: a hat or a staff never
//! makes it taller) weighs `mass × h³ / 1.8³` (75 kg at 1.8 m by default), shared by its segments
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

/// The height, in metres, the job's `mass` is the mass of.
const REFERENCE_HEIGHT: f64 = 1.8;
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

/// Each part's mass: `parts` with their `capsules`, `roles` and `sides`, the job's `mass`.
pub(super) fn masses(
    parts: &[Part],
    capsules: &[Capsule],
    (roles, sides): (&[Role], &[i8]),
    mass: f64,
) -> Vec<f64> {
    let volumes: Vec<f64> = capsules.iter().map(Capsule::volume).collect();
    let total: f64 = volumes.iter().sum();
    if roles.iter().all(|&r| r == Role::Other) {
        return volumes.iter().map(|v| v * mass / HUMAN_VOLUME).collect();
    }
    let human = (parts.iter().zip(roles)).filter(|(_, &role)| role != Role::Other);
    let heights = human.flat_map(|(part, _)| part.points.iter().map(|p| p[1]));
    let span = (f64::INFINITY, f64::NEG_INFINITY);
    let (low, high) = heights.fold(span, |(l, h), y| (l.min(y), h.max(y)));
    let h = if high > low {
        high - low
    } else {
        REFERENCE_HEIGHT
    };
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
