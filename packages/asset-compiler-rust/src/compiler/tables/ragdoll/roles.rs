//! Each part's role and side in the body. The names first (`names.rs`): they hold when they name
//! exactly one pelvis, a head, and an upper arm and a thigh on each side; the chest is then the
//! spine part the upper arms hang from, and every other chest-named part a spine part. Else the
//! tree (`topology.rs`), whose parts of a limb's segment after its first join that first part. A
//! part on the body's middle is sided 0; another takes the side its name says, else the one its
//! rest position gives across the model's facing.
use super::names::{unsided, Role};
use super::select::{mean_of, Part};
use super::skinned::Bone;
use std::collections::HashMap;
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

/// `v` on the ground plane, unit; none for a vertical or null `v`.
fn level(v: [f64; 3]) -> Option<[f64; 3]> {
    unit(sub(v, std::array::from_fn(|e| UP[e] * dot(v, UP))))
}

/// Whether each part has a twin: a part of its role on the other side whose bone's name reads the
/// same once the side's word is taken out (`names::unsided`: `calf_l`, `calf_r`), the k-th of a
/// side read so beside the k-th of the other. A part one side keeps alone — a paw kept by the prop
/// it holds where its twin merged, a prop, the arm of a one-armed body — has none and shifts no
/// other part's twin, wherever it lies among the parts.
fn twins(bones: &[Bone], parts: &[Part], roles: &[Role]) -> Vec<bool> {
    let names: Vec<String> = (parts.iter())
        .map(|part| unsided(&bones[part.bone].name))
        .collect();
    let key = |at: usize| (parts[at].side, roles[at], names[at].as_str());
    // Each part's rank among its side's parts read alike, and how many each side holds of each.
    let mut held: HashMap<(i8, Role, &str), usize> = HashMap::new();
    let ranks: Vec<usize> = (0..parts.len())
        .map(|at| {
            let count = held.entry(key(at)).or_default();
            *count += 1;
            *count - 1
        })
        .collect();
    (0..parts.len())
        .map(|at| {
            let (side, role, name) = key(at);
            side != 0 && ranks[at] < held.get(&(-side, role, name)).copied().unwrap_or(0)
        })
        .collect()
}

/// The body's left the twins of the named sides give, level and unit: from the right parts'
/// joints to the left ones', each part off the middle paired with its twin (`twins`), a part with
/// no twin left out, and every `other` part unless `other`; none for no twin, or joints that
/// coincide.
fn across(bones: &[Bone], parts: &[Part], roles: &[Role], other: bool) -> Option<[f64; 3]> {
    let paired = twins(bones, parts, roles);
    let read = |at: usize| {
        let role = roles[at];
        paired[at] && !role.central() && (other || role != Role::Other)
    };
    let joints = |side: i8| -> Vec<[f64; 3]> {
        (0..parts.len())
            .filter(|&at| parts[at].side == side && read(at))
            .map(|at| bones[parts[at].bone].origin)
            .collect()
    };
    // As many left as right: a role's twins on each side.
    let (left, right) = (joints(-1), joints(1));
    if left.is_empty() {
        return None;
    }
    level(sub(mean(left.iter().copied()), mean(right.iter().copied())))
}

/// The facing its feet point to: their vertices' mean off their joints, level; none for no foot.
fn feet(bones: &[Bone], parts: &[Part], roles: &[Role]) -> Option<[f64; 3]> {
    let toes = (parts.iter().zip(roles))
        .filter(|(_, role)| **role == Role::Foot)
        .map(|(part, _)| sub(part.mean, bones[part.bone].origin));
    let toes: Vec<[f64; 3]> = toes.collect();
    let toward = (!toes.is_empty()).then(|| mean(toes.iter().copied()));
    toward.and_then(level)
}

/// The facing: the body's left its sides' twins give (`across`), turned a quarter about the up —
/// the skeleton's, never the skin's, and pairs alone, so a staff held in one hand, a shield on one
/// arm or a hand merged into its forearm on one side only never turns the trunk's capsules nor the
/// joints —; else the one its feet point to; else, where neither gives a level direction — a
/// creature, every part `other`, or a human whose twins' joints coincide or stand one over the
/// other, with no foot pointing level —, the left its twins give with its `other` parts among
/// them; else glTF's front.
fn facing(bones: &[Bone], parts: &[Part], roles: &[Role]) -> [f64; 3] {
    let turned = |left: [f64; 3]| cross(left, UP);
    (across(bones, parts, roles, false).map(turned))
        .or_else(|| feet(bones, parts, roles))
        .or_else(|| across(bones, parts, roles, true).map(turned))
        .unwrap_or(FRONT)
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
fn sides(parts: &[Part], roles: &[Role], facing: [f64; 3]) -> Vec<i8> {
    let middle = (roles.iter().position(|&r| r == Role::Pelvis)).unwrap_or(0);
    let middle = parts[middle].mean;
    let left = cross(UP, facing);
    (parts.iter().zip(roles))
        .map(|(part, role)| {
            let off = dot(sub(part.mean, middle), left);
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

/// The roles, the sides and the facing of the body the parts make, and the parts: those of a
/// limb's segment the tree found after its first joined to it, unless the job keeps every bone
/// (`keep`).
pub(super) fn assign(bones: &[Bone], parts: Vec<Part>, keep: bool) -> (Vec<Part>, Body) {
    let mut roles: Vec<Role> = parts.iter().map(|part| part.role).collect();
    let facing = self::facing(bones, &parts, &roles);
    let sides = self::sides(&parts, &roles, facing);
    if named_body(&roles, &sides) {
        chest(&parts, &mut roles);
        return (
            parts,
            Body {
                roles,
                sides,
                facing,
            },
        );
    }
    roles = topology::roles(bones, &parts);
    let parts = repeats(bones, parts, &mut roles, keep);
    let facing = self::facing(bones, &parts, &roles);
    let sides = self::sides(&parts, &roles, facing);
    (
        parts,
        Body {
            roles,
            sides,
            facing,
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
