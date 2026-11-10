//! Each part's role and side in the body. The names first (`names.rs`): they hold when they name
//! a pelvis, a head, and an upper arm and a thigh on each side; the chest is then the spine part
//! the upper arms hang from, and every other chest-named part a spine part. Else the tree
//! (`topology.rs`). A part on the body's middle is sided 0; another takes the side its name says,
//! else the one its rest position gives across the model's facing.
use super::names::Role;
use super::select::Part;
use super::skinned::Bone;
use trillion3d_math::vector::vec3::{cross, unit};
use trillion3d_math::vector::vecn::{dot, mean, sub};

mod topology;

/// The model's up: glTF's `+Y`.
pub(super) const UP: [f64; 3] = [0.0, 1.0, 0.0];
/// The model's facing when nothing tells it: glTF's front, `+Z`.
const FRONT: [f64; 3] = [0.0, 0.0, 1.0];
/// How far, in metres, a part's centre may lie off the body's middle and still be sided 0 when
/// its name names no side.
const MIDDLE: f64 = 0.01;

/// The body the parts make: each part's role and side, and the direction the body faces, in the
/// model, horizontal and unit.
pub(super) struct Body {
    pub roles: Vec<Role>,
    pub sides: Vec<i8>,
    pub facing: [f64; 3],
}

/// Where part `part` lies: the mean of its vertices, its bone's origin for none.
pub(super) fn centre(bones: &[Bone], part: &Part) -> [f64; 3] {
    match part.points.is_empty() {
        true => bones[part.bone].origin,
        false => mean(part.points.iter().copied()),
    }
}

/// `v` on the ground plane, unit; none for a vertical or null `v`.
fn level(v: [f64; 3]) -> Option<[f64; 3]> {
    unit(sub(v, std::array::from_fn(|e| UP[e] * dot(v, UP))))
}

/// The facing the named sides give — the body's left, from its right parts to its left ones,
/// turned a quarter about the up —, else the one its feet point to, else glTF's front.
fn facing(bones: &[Bone], parts: &[Part], roles: &[Role]) -> [f64; 3] {
    let sided = |side: i8| -> Vec<[f64; 3]> {
        (parts.iter().zip(roles))
            .filter(|(part, role)| part.side == side && !role.central())
            .map(|(part, _)| centre(bones, part))
            .collect()
    };
    let (left, right) = (sided(-1), sided(1));
    if !left.is_empty() && !right.is_empty() {
        let across = sub(mean(left.iter().copied()), mean(right.iter().copied()));
        if let Some(left) = level(across) {
            return cross(left, UP);
        }
    }
    let toes = (parts.iter().zip(roles))
        .filter(|(_, role)| **role == Role::Foot)
        .map(|(part, _)| sub(centre(bones, part), bones[part.bone].origin));
    let toes: Vec<[f64; 3]> = toes.collect();
    let toward = (!toes.is_empty()).then(|| mean(toes.iter().copied()));
    toward.and_then(level).unwrap_or(FRONT)
}

/// Whether the roles name a body: one pelvis, a head, and an upper arm and a thigh each side.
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
/// lies on, from the pelvis or the root, across the facing — the body's left is `up × facing`.
fn sides(bones: &[Bone], parts: &[Part], roles: &[Role], facing: [f64; 3]) -> Vec<i8> {
    let middle = (roles.iter().position(|&r| r == Role::Pelvis)).unwrap_or(0);
    let middle = centre(bones, &parts[middle]);
    let left = cross(UP, facing);
    (parts.iter().zip(roles))
        .map(|(part, role)| {
            let off = dot(sub(centre(bones, part), middle), left);
            if role.central() {
                0
            } else if part.side != 0 {
                part.side
            } else if off.abs() > MIDDLE {
                -off.signum() as i8
            } else {
                0
            }
        })
        .collect()
}

/// The roles, the sides and the facing of the body the parts make.
pub(super) fn assign(bones: &[Bone], parts: &[Part]) -> Body {
    let mut roles: Vec<Role> = parts.iter().map(|part| part.role).collect();
    let mut facing = self::facing(bones, parts, &roles);
    let mut sides = self::sides(bones, parts, &roles, facing);
    if named_body(&roles, &sides) {
        chest(parts, &mut roles);
    } else {
        roles = topology::roles(bones, parts);
        facing = self::facing(bones, parts, &roles);
        sides = self::sides(bones, parts, &roles, facing);
    }
    Body {
        roles,
        sides,
        facing,
    }
}
