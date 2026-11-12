//! Each part's mass, in kilograms. A human body — one whose parts the fit gave human roles — `h`
//! metres tall weighs `mass × h³ / referenceHeight³` (75 kg at 1.8 m by default), its height read
//! from its skeleton, never from its skin (`height`), the joints of its bones joined into a part as
//! much as those of its parts: so a hat, hair or a prop held, whose vertices the head or the hand
//! holds, never makes it taller nor heavier, and a coarse fit that folds its arms into its chest
//! leaves its height as it was. Only a skeleton naming no shoulder or no leg is measured by its
//! skin (`skin_height`). It is shared by its segments as `massShares` says, by default as a
//! human's is (Winter, *Biomechanics and Motor Control of Human Movement*, 2009, table 4.1, after
//! Dempster 1955): head and neck 8.1 %, trunk 49.7 %, upper arm 2.8 %, forearm 1.6 %, hand 0.6 %,
//! thigh 10 %, shank 4.65 %, foot 1.45 %; a segment's share split by volume between its parts (the
//! trunk's pelvis, spine and chest parts). A limb's segment the body lacks — a hand or a foot
//! merged by its size into the forearm or the shank — gives its share to the segment above it on
//! its limb and side, which holds its vertices; the shares of the segments still missing are
//! spread over those it has. Its `other` parts — a tail's and a wing's too — weigh their capsules'
//! volume at the body's mean density, its human volume read from its own skin alone
//! (`own_volume`): so a helmet or a backpack never makes a head or a chest heavy, and a staff held
//! never makes them lighter. Any other body — none of its parts a human segment's: a dog, a bird,
//! a snake — weighs its capsules' volume at a human's density, `mass / humanVolume` (75 kg over
//! 0.075 m³, 1000 kg/m³, by default, as Unreal weighs a body by its volume at its material's
//! density): never a mass from its height alone.
use super::capsule::Capsule;
use super::names::{read, role_in, Role};
use super::select::Part;
use super::skinned::Bone;
use crate::compiler::args::RagdollSettings;
use trillion3d_math::vector::vecn::{length, mean, sub};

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

/// The human segment a part of role `role` is of, by its rank in `massShares`: the trunk, the head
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
        Role::Tail | Role::Wing | Role::ForeLeg | Role::HindLeg | Role::Other => None,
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

/// The segments of a head, a hand and a foot (`segment`): each takes what is worn or held on it
/// (`Role::extremity`).
const ENDS: [u8; 3] = [1, 4, 7];

/// A human segment of a body: its rank in `massShares` and its side, its share of the body — with
/// those of the segments below it on its limb that the body lacks —, and its parts' volume.
type Segment = ((u8, i8), f64, f64);

/// The volume of the human body `segments` make, as the segments of its own skin alone give it —
/// the trunk's and the limbs' but the ends (`ENDS`), which take a hat worn or a prop held, and but
/// a segment holding one the body lacks, which takes its vertices —, scaled by their shares to the
/// whole body, whose segments' shares sum to `shares`; none where they have no volume.
fn own_volume(segments: &[Segment], shares: f64) -> Option<f64> {
    let own = |&((k, side), ..): &Segment| {
        let below = || segments.iter().any(|s| s.0 == (k + 1, side));
        !ENDS.contains(&k) && (k == limb_end(k) || below())
    };
    let (share, volume) = (segments.iter().filter(|&s| own(s)))
        .fold((0.0, 0.0), |(share, volume), s| (share + s.1, volume + s.2));
    (volume > 0.0).then(|| volume * shares / share)
}

/// The mean joint of the segments of role `role` among `count` joints — `of(at)` the role, the
/// parent and the place of each —, each segment at its first, whose parent is of another role;
/// none where none is of it.
fn segments_joint(
    count: usize,
    role: Role,
    of: impl Fn(usize) -> (Role, Option<usize>, [f64; 3]),
) -> Option<[f64; 3]> {
    let found: Vec<[f64; 3]> = (0..count)
        .map(&of)
        .filter(|&(r, parent, _)| r == role && parent.is_none_or(|p| of(p).0 != role))
        .map(|(.., at)| at)
        .collect();
    (!found.is_empty()).then(|| mean(found.iter().copied()))
}

/// Each bone's role by its name, down the skeleton (`names::read`, `role_in`): what its name says
/// it is, whether it made a part or joined one.
fn named_roles(bones: &[Bone]) -> Vec<Role> {
    let mut roles: Vec<Role> = Vec::with_capacity(bones.len());
    for bone in bones {
        let parent = bone.parent.map(|p| roles[p]);
        roles.push(role_in(read(&bone.name), parent));
    }
    roles
}

/// The height the skin gives a body whose skeleton names no shoulder or no leg: its human
/// segments' vertices' extent along the model's up; `tall`, the `referenceHeight`, for a skin of
/// no extent.
fn skin_height(parts: &[Part], roles: &[Role], tall: f64) -> f64 {
    let human = (parts.iter().zip(roles)).filter(|(_, &role)| segment(role).is_some());
    let heights = human.flat_map(|(part, _)| part.points.iter().map(|p| p[1]));
    let span = (f64::INFINITY, f64::NEG_INFINITY);
    let (low, high) = heights.fold(span, |(l, h), y| (l.min(y), h.max(y)));
    if high > low {
        high - low
    } else {
        tall
    }
}

/// The height of the human body whose `parts` of roles `roles` hang from the skeleton `bones`, in
/// the model: the span from its shoulders' joints to its ankles', else its knees' or its hips',
/// each the mean of its segments' first joints, over the share of a human's height between them —
/// a span in space, so a T- or an A-pose, standing or lying, give the same. A joint is its parts',
/// else that of the bones its names say are so (`named_roles`), joined into a part by the fit or
/// not: a coarse fit folding the arms into the chest, or a foot into its shank, leaves the joints
/// where the skeleton holds them. A body whose skeleton names none of them is measured by its skin
/// (`skin_height`), `tall` for a skin of no extent.
fn height(parts: &[Part], bones: &[Bone], roles: &[Role], tall: f64) -> f64 {
    let named = named_roles(bones);
    let joint = |role: Role| {
        let part = |at: usize| (roles[at], parts[at].parent, bones[parts[at].bone].origin);
        let bone = |at: usize| (named[at], bones[at].parent, bones[at].origin);
        segments_joint(parts.len(), role, part).or_else(|| segments_joint(bones.len(), role, bone))
    };
    let low = LEG
        .iter()
        .find_map(|&(role, share)| Some((joint(role)?, share)));
    let span = joint(Role::UpperArm).zip(low);
    let h = span.map_or(0.0, |(top, (low, share))| {
        length(sub(top, low)) / (SHOULDER - share)
    });
    if h > 0.0 {
        h
    } else {
        skin_height(parts, roles, tall)
    }
}

/// Each part's mass: `parts` hanging from the skeleton `bones`, their `capsules`, `roles` and
/// `sides`, by the job's settings `s`.
pub(super) fn masses(
    (parts, bones): (&[Part], &[Bone]),
    capsules: &[Capsule],
    (roles, sides): (&[Role], &[i8]),
    s: &RagdollSettings,
) -> Vec<f64> {
    let (mass, laws) = (s.mass, &s.laws);
    let (tall, shares_of) = (laws.reference_height, laws.mass_shares);
    let volumes: Vec<f64> = capsules.iter().map(Capsule::volume).collect();
    let total: f64 = volumes.iter().sum();
    if roles.iter().all(|&r| segment(r).is_none()) {
        return volumes
            .iter()
            .map(|v| v * mass / laws.human_volume)
            .collect();
    }
    let h = height(parts, bones, roles, tall);
    let body = mass * (h * h * h) / (tall * tall * tall);
    // Each segment — by its rank and side —, its share and the volume of its parts.
    let key = |at: usize| segment(roles[at]).map(|k| (k, sides[at]));
    let mut segments: Vec<Segment> = Vec::new();
    for (at, &volume) in volumes.iter().enumerate() {
        let Some(k) = key(at) else {
            continue;
        };
        match segments.iter_mut().find(|s| s.0 == k) {
            Some(s) => s.2 += volume,
            None => segments.push((k, shares_of[usize::from(k.0)], volume)),
        }
    }
    // The segments below each on its limb and side that the body lacks: their shares its own.
    for at in 0..segments.len() {
        let ((k, side), ..) = segments[at];
        let mut below = k + 1;
        while below <= limb_end(k) && !segments.iter().any(|s| s.0 == (below, side)) {
            segments[at].1 += shares_of[usize::from(below)];
            below += 1;
        }
    }
    // The body's mean density: its mass over its volume, its human part's read from its own skin
    // (`own_volume`), so a staff held never makes its `other` parts lighter.
    let others_volume: f64 = (volumes.iter().enumerate())
        .filter(|&(at, _)| key(at).is_none())
        .map(|(_, volume)| volume)
        .sum();
    let shares: f64 = segments.iter().map(|s| s.1).sum();
    let density = body / own_volume(&segments, shares).map_or(total, |own| own + others_volume);
    let others: f64 = (volumes.iter().enumerate())
        .filter(|&(at, _)| key(at).is_none())
        .map(|(_, volume)| volume * density)
        .sum();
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
