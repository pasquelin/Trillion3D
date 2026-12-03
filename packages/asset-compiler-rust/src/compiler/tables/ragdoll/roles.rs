//! Each part's role and side in the body. The names first (`names.rs`): they hold when they name
//! exactly one pelvis, a head, and an upper arm and a thigh on each side, whatever way the rest
//! pose lies; the chest is then the spine part the upper arms hang from, and every other
//! chest-named part a spine part. Else the tree (`topology.rs`) — a person's, else a
//! creature's —, whose parts of a limb's segment after its first join that first part, a tail or
//! a wing its name tells kept where the tree gives none. A part on the body's middle is sided 0;
//! another takes the side its name says, else the one its rest position gives across the model's
//! facing — a creature's from its hind legs toward its fore legs or its wings —, a part lying
//! within `middleShare` of the skeleton's size of the middle none; a creature's wing or leg is one
//! side, the one its part lying farthest off the middle gives.
use super::names::Role;
use super::select::{mean_of, Part};
use super::skinned::Bone;
use super::twins::twins;
use crate::compiler::args::RagdollSettings;
use trillion3d_math::geometry::aabb::{aabb_of, diagonal};
use trillion3d_math::vector::vec3::{cross, unit};
use trillion3d_math::vector::vecn::{dot, length, mean, sub};

mod topology;

/// The model's up: glTF's `+Y`.
pub(super) const UP: [f64; 3] = [0.0, 1.0, 0.0];
/// The model's down, along gravity.
pub(super) const DOWN: [f64; 3] = [0.0, -1.0, 0.0];
/// The model's facing when nothing tells it: glTF's front, `+Z`.
const FRONT: [f64; 3] = [0.0, 0.0, 1.0];

/// The body the parts make: each part's role and side, the direction the body faces, in the
/// model, horizontal and unit, and the skeleton's size.
pub(super) struct Body {
    pub roles: Vec<Role>,
    pub sides: Vec<i8>,
    pub facing: [f64; 3],
    /// The diagonal of the box around the skeleton's bones' origins at rest, metres: the length
    /// the body's own thresholds are shares of.
    pub size: f64,
}

impl Body {
    /// Whether parts `a` and `b` are of one role and one side: of one limb, one segment.
    pub(super) fn alike(&self, a: usize, b: usize) -> bool {
        self.roles[a] == self.roles[b] && self.sides[a] == self.sides[b]
    }
}

/// How far along a chain through `joints` each joint lies, the first at 0.
pub(super) fn along(joints: impl Iterator<Item = [f64; 3]>) -> Vec<f64> {
    let mut last: Option<[f64; 3]> = None;
    let steps = joints.scan(0.0, move |sum, joint| {
        *sum += last.map_or(0.0, |before| length(sub(joint, before)));
        last = Some(joint);
        Some(*sum)
    });
    steps.collect()
}

/// `v` on the ground plane: its height taken out.
pub(super) fn flat(v: [f64; 3]) -> [f64; 3] {
    sub(v, UP.map(|u| u * dot(v, UP)))
}

/// `v` on the ground plane, unit; none for a vertical or null `v`.
fn level(v: [f64; 3]) -> Option<[f64; 3]> {
    unit(flat(v))
}

/// The level way from the mean of the points `at` gives of the parts `from` picks to the mean of
/// those `to` picks, of `count` parts; none where either picks none, or the way is vertical.
fn apart(
    count: usize,
    at: impl Fn(usize) -> [f64; 3],
    from: impl Fn(usize) -> bool,
    to: impl Fn(usize) -> bool,
) -> Option<[f64; 3]> {
    let centre = |picks: &dyn Fn(usize) -> bool| {
        let picked: Vec<[f64; 3]> = (0..count).filter(|&i| picks(i)).map(&at).collect();
        (!picked.is_empty()).then(|| mean(picked.iter().copied()))
    };
    level(sub(centre(&to)?, centre(&from)?))
}

/// The facing the named sides give — the body's left, from its right twins' joints to its left
/// twins' (`twins`), `other` parts left out, turned a quarter about the up —, else the one its feet
/// point to, else a creature's: from its hind legs and its tail toward its fore legs and its
/// wings, else the one its `other` twins give, else glTF's front. Joints, not the parts' vertices:
/// a staff held out in one hand moves its hand's vertices, never its wrist.
fn facing(bones: &[Bone], parts: &[Part], roles: &[Role]) -> [f64; 3] {
    let (count, paired) = (parts.len(), twins(bones, parts, roles));
    let joint = |at: usize| bones[parts[at].bone].origin;
    let twin = |other: bool, side: i8| {
        let paired = &paired;
        move |at: usize| {
            let role = roles[at];
            paired[at]
                && parts[at].side == side
                && !role.central()
                && (role == Role::Other) == other
        }
    };
    let across = |other: bool| apart(count, joint, twin(other, 1), twin(other, -1));
    if let Some(left) = across(false) {
        return cross(left, UP);
    }
    let toes = (parts.iter().zip(roles))
        .filter(|(_, role)| **role == Role::Foot)
        .map(|(part, _)| sub(part.mean, bones[part.bone].origin));
    let toes: Vec<[f64; 3]> = toes.collect();
    let toward = (!toes.is_empty()).then(|| mean(toes.iter().copied()));
    let back = |at: usize| matches!(roles[at], Role::HindLeg | Role::Tail);
    let ahead = |at: usize| matches!(roles[at], Role::ForeLeg | Role::Wing);
    (toward.and_then(level))
        .or_else(|| apart(count, |at| parts[at].mean, back, ahead))
        .or_else(|| across(true).map(|left| cross(left, UP)))
        .unwrap_or(FRONT)
}

/// Whether the roles name a body: one pelvis, a head, and an upper arm and a thigh each side —
/// a person, whatever way its rest pose lies.
fn named_body(roles: &[Role], sides: &[i8]) -> bool {
    let count = |role: Role| roles.iter().filter(|&&r| r == role).count();
    let both = |role: Role| {
        [-1, 1]
            .iter()
            .all(|side| (roles.iter().zip(sides)).any(|(&r, s)| r == role && s == side))
    };
    count(Role::Pelvis) == 1 && count(Role::Head) >= 1 && both(Role::UpperArm) && both(Role::Thigh)
}

/// The chest: the spine part each upper arm hangs from; every other chest-named part a spine part.
fn chest(parts: &[Part], roles: &mut [Role]) {
    let holders: Vec<usize> = (parts.iter().zip(roles.iter()))
        .filter(|(_, &role)| role == Role::UpperArm)
        .filter_map(|(part, _)| part.parent)
        .filter(|&p| matches!(roles[p], Role::Spine | Role::Chest))
        .collect();
    if holders.is_empty() {
        return;
    }
    for (at, role) in roles.iter_mut().enumerate() {
        if holders.contains(&at) {
            *role = Role::Chest;
        } else if *role == Role::Chest {
            *role = Role::Spine;
        }
    }
}

/// The side of each part: 0 on the middle; the side its name says; else the side its centre
/// lies on, from the pelvis or the root, across the facing — the body's left is `up × facing` —,
/// none within `middle` metres of it; a creature's wing's or leg's part its limb's, the side of the
/// limb's part lying farthest off the middle.
fn sides(parts: &[Part], roles: &[Role], facing: [f64; 3], middle: f64) -> Vec<i8> {
    let centre = (roles.iter().position(|&r| r == Role::Pelvis)).unwrap_or(0);
    let (centre, left) = (parts[centre].mean, cross(UP, facing));
    let mut off: Vec<f64> = (parts.iter())
        .map(|part| dot(sub(part.mean, centre), left))
        .collect();
    // Whether part `at` goes on its parent part's limb.
    let in_limb = |at: usize| -> Option<usize> {
        (parts[at].parent).filter(|&p| roles[at].hinged() && roles[p] == roles[at])
    };
    // Children first: a limb's first part holds the offset of its part lying farthest off.
    for at in (0..parts.len()).rev() {
        if let Some(p) = in_limb(at).filter(|&p| off[at].abs() > off[p].abs()) {
            off[p] = off[at];
        }
    }
    // Parents first: a limb's other parts take its first part's side.
    let mut sides = vec![0; parts.len()];
    for at in 0..parts.len() {
        sides[at] = match (roles[at].central(), parts[at].side, in_limb(at)) {
            (true, ..) => 0,
            (false, 0, Some(p)) => sides[p],
            (false, 0, None) if off[at].abs() > middle => -off[at].signum() as i8,
            (false, named, _) => named,
        };
    }
    sides
}

/// The size of the skeleton `bones` make: the diagonal of the box around their origins, metres.
fn size(bones: &[Bone]) -> f64 {
    let (low, high) = aabb_of(bones.iter().map(|bone| bone.origin));
    diagonal(low, high)
}

/// The roles, the sides and the facing of the body the parts make, by the settings `s`, and the
/// parts: those of a limb's segment the tree found after its first joined to it, unless the job
/// keeps every bone (`bodyForAll`).
pub(super) fn assign(bones: &[Bone], parts: Vec<Part>, s: &RagdollSettings) -> (Vec<Part>, Body) {
    let size = self::size(bones);
    let middle = s.laws.middle_share * size;
    let mut roles: Vec<Role> = parts.iter().map(|part| part.role).collect();
    let facing = self::facing(bones, &parts, &roles);
    let sides = self::sides(&parts, &roles, facing, middle);
    if named_body(&roles, &sides) {
        chest(&parts, &mut roles);
        return (
            parts,
            Body {
                roles,
                sides,
                facing,
                size,
            },
        );
    }
    roles = topology::roles(bones, &parts, &s.laws);
    // A tail or a wing its name tells is one where the tree gave its part no role.
    for (role, part) in roles.iter_mut().zip(&parts) {
        if *role == Role::Other && matches!(part.role, Role::Tail | Role::Wing) {
            *role = part.role;
        }
    }
    let parts = repeats(bones, parts, &mut roles, s.body_for_all);
    let facing = self::facing(bones, &parts, &roles);
    let sides = self::sides(&parts, &roles, facing, middle);
    (
        parts,
        Body {
            roles,
            sides,
            facing,
            size,
        },
    )
}

/// Each part of a role a body has one of a side, under a part of that role (a twist part in a
/// limb's segment, a second neck part), gives its vertices to the first part of the run and goes;
/// one the job keeps apart (`keep`, a bone asked) stays: an arm's or a leg's twist part or a
/// second neck part with its segment's role (`write.rs` holds it straight on it), one under a
/// head, a hand or a foot — a jaw, a finger, a toe, a prop — `other`. The parts left keep their
/// order, parents first.
fn repeats(bones: &[Bone], parts: Vec<Part>, roles: &mut Vec<Role>, keep: bool) -> Vec<Part> {
    let mut into: Vec<usize> = (0..parts.len()).collect();
    // The runs as the tree gave them, a finger kept apart under another still in its hand's.
    let given = roles.clone();
    for (at, part) in parts.iter().enumerate() {
        match part.parent {
            Some(p) if given[at].single() && given[at] == given[p] => match keep || part.forced {
                true if given[at].extremity() => roles[at] = Role::Other,
                true => {}
                false => into[at] = into[p],
            },
            _ => {}
        }
    }
    let (mut rank, mut kept_roles) = (vec![0; parts.len()], Vec::new());
    // The parts kept, and whether each took another's vertices: its mean is read again.
    let (mut kept, mut grew): (Vec<Part>, Vec<bool>) = (Vec::new(), Vec::new());
    for (at, mut part) in parts.into_iter().enumerate() {
        if into[at] != at {
            let held = rank[into[at]];
            kept[held].points.append(&mut part.points);
            grew[held] = true;
            continue;
        }
        rank[at] = kept.len();
        part.parent = part.parent.map(|p| rank[into[p]]);
        kept.push(part);
        kept_roles.push(roles[at]);
        grew.push(false);
    }
    for (part, _) in kept.iter_mut().zip(grew).filter(|(_, took)| *took) {
        part.mean = mean_of(&part.points, bones[part.bone].origin);
    }
    *roles = kept_roles;
    kept
}

#[cfg(test)]
mod tests;
