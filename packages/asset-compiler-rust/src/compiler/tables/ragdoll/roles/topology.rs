//! The roles the tree of parts gives when the names give none: the pelvis is the part nearest the
//! root where three chains or more meet; of its chains the one reaching highest goes up, through
//! spine parts, to the chest, where it splits again, and on through the neck to the head, of that
//! chain of highest children the part past its first holding the most vertices, every part under
//! it the head's (a jaw, the eyes, a hat); the two of the pelvis's other chains that reach lowest
//! are the legs, the chest's two that reach farthest across the arms. A limb's segments by their
//! lengths, never by a part's rank along it, so a twist part does not shift them: an arm's first
//! part a clavicle (`other`) when shorter than `clavicleLength` of the rest and lying near the
//! chest's up axis, across toward the shoulder (`clavicleMidline`); a leg's foot its first part
//! past the second turned `footTurn` or more off the vertical, an arm's hand its first part past
//! the second where the chain turns `handTurn` or more (a prop held, a bent wrist), either past
//! where a bent knee or elbow turns it (`endReach`), or where the chain splits into fingers past
//! the elbow (`splitReach`), else an arm's first part `endReach` of the way to its fingertips (a
//! finger in line with its hand), else the last; the knee or the elbow the joint between nearest
//! the share of the way to the ankle or the wrist a thigh or an upper arm takes of a human limb
//! (`thighShare`, `upperArmShare`); each segment's parts its role, every part under a foot or a
//! hand — a toe, a finger, a prop — the foot's or the hand's. Human roles only for a body
//! standing as one — a head, two thighs, two upper arms, each segment counted once however many
//! parts it holds, and a chest leaning less than `uprightAngle` off the vertical through the
//! pelvis —: a tree with such
//! a meeting and no such body (a dog, a bird, a dragon) is read as a creature (`animal.rs`); one
//! with no meeting, or none of either (a spider, a snake), has every part `other`.
//!
//! The defaults (`RagdollLaws`): a thigh takes 0.5 of the hip-to-ankle length, 0.245 of the height
//! for the thigh and 0.246 for the shank, an upper arm 0.56 of the shoulder-to-wrist length, 0.186
//! and 0.146 (Drillis and Contini 1966, after Winter's *Biomechanics and Motor Control of Human
//! Movement*, 2009, fig. 4.1); a foot or a hand turning lies 0.7 of the way along, past where a
//! knee or an elbow bent at rest turns it and short of a human ankle (0.87 of the way to the toes)
//! or wrist (0.75 of the way to the fingertips), a hand splitting into fingers half the way, past
//! the elbow (0.42) however long the fingers kept; a clavicle's joint lies 0.15 to 0.35 of the
//! upper arm's reach across on rigs, an upper arm's 0.55 or more of its twist part's, and a
//! clavicle drawn from the sternum in front of the axis, never across: 0.5 parts them.
use super::super::angles::cos;
use super::super::names::Role;
use super::super::select::Part;
use super::super::skinned::Bone;
use super::super::tree::Tree;
use super::{along, UP};
use crate::compiler::args::RagdollLaws;
use trillion3d_math::vector::vecn::{dot, length, sub};

mod animal;

/// The rank along a limb's `chain` of its foot or its hand, an arm's when `arm`, `reach` how far
/// along the chain each part's joint lies, by the laws `laws`: a leg's first part past its second
/// turned off the vertical past its knee; an arm's first where it splits into fingers past its
/// elbow or turns to a prop held or a bent hand past where a bent elbow turns it, else its first
/// that far along to its fingertips (a finger in line with its hand); else the last.
fn foot_or_hand(
    tree: &Tree<'_>,
    (chain, arm): (&[usize], bool),
    reach: &[f64],
    laws: &RagdollLaws,
) -> usize {
    let (end_reach, split_reach) = (laws.end_reach, laws.split_reach);
    let last = chain.len() - 1;
    // A part's direction: toward the next part, the last toward its vertices.
    let direction = |k: usize| {
        let to = chain
            .get(k + 1)
            .map_or(tree.parts[chain[k]].mean, |&n| tree.origin(n));
        sub(to, tree.origin(chain[k]))
    };
    // Whether part `k`'s joint lies the share `of` of the way to `far`.
    let past = |k: usize, of: f64, far: f64| reach[k] >= of * far;
    if !arm {
        let foot_turn = cos(laws.foot_turn.to_radians());
        let off_vertical = |k: usize| {
            let d = direction(k);
            dot(d, UP).abs() < foot_turn * length(d)
        };
        return (2..chain.len())
            .find(|&k| past(k, end_reach, reach[last]) && off_vertical(k))
            .unwrap_or(last);
    }
    // Where the chain turns to a prop held or a bent hand, past where a bent elbow turns it, or
    // splits into fingers past the elbow.
    let hand_turn = cos(laws.hand_turn.to_radians());
    let wrist = |k: usize| {
        let before = sub(tree.origin(chain[k]), tree.origin(chain[k - 1]));
        let after = direction(k);
        let turns = dot(before, after) < hand_turn * length(before) * length(after);
        let splits = tree.children[chain[k]].len() >= 2;
        (turns && past(k, end_reach, reach[last])) || (splits && past(k, split_reach, reach[last]))
    };
    // How far past the last joint its vertices reach: a hand's fingertips.
    let tip = chain[last];
    let beyond = (tree.parts[tip].points.iter())
        .map(|&p| length(sub(p, tree.origin(tip))))
        .fold(0.0, f64::max);
    (2..last)
        .find(|&k| wrist(k))
        .or_else(|| (2..last).find(|&k| past(k, end_reach, reach[last] + beyond)))
        .unwrap_or(last)
}

/// The roles along a limb's `chain` from the body, an arm's when `arm`, by its segments' lengths
/// and the laws `laws`; every part under its foot or its hand the foot's or the hand's.
fn limb(tree: &Tree<'_>, (chain, arm): (&[usize], bool), laws: &RagdollLaws, into: &mut [Role]) {
    // The distance between the joints of parts `a` and `b`.
    let gap = |a: usize, b: usize| length(sub(tree.origin(b), tree.origin(a)));
    // How far a part's joint lies across the up axis of the part the limb hangs from, toward the
    // limb's second part's.
    let body = tree.parts[chain[0]].parent.unwrap_or(chain[0]);
    let across = |at: usize| dot(tree.level(at, body), tree.level(chain[1], body));
    let clavicle = arm
        && chain.len() >= 3
        && gap(chain[0], chain[1]) < laws.clavicle_length * gap(chain[1], chain[chain.len() - 1])
        && across(chain[0]) < laws.clavicle_midline * across(chain[1]);
    if clavicle {
        into[chain[0]] = Role::Other;
    }
    let chain = &chain[usize::from(clavicle)..];
    let [upper, lower, end] = match arm {
        true => [Role::UpperArm, Role::LowerArm, Role::Hand],
        false => [Role::Thigh, Role::Calf, Role::Foot],
    };
    if chain.len() < 3 {
        for (&at, role) in chain.iter().zip([upper, lower]) {
            into[at] = role;
        }
        return;
    }
    let reach = along(chain.iter().map(|&at| tree.origin(at)));
    let foot = foot_or_hand(tree, (chain, arm), &reach, laws);
    let aim = reach[foot]
        * if arm {
            laws.upper_arm_share
        } else {
            laws.thigh_share
        };
    let middle = (1..foot)
        .min_by(|&a, &b| (reach[a] - aim).abs().total_cmp(&(reach[b] - aim).abs()))
        .unwrap_or(1);
    for (k, &at) in chain.iter().enumerate().take(foot) {
        into[at] = if k < middle { upper } else { lower };
    }
    tree.give(chain[foot], end, into);
}

/// From the chest up, the chain of the highest children: its head the part past its first holding
/// the most vertices — the nearer the chest of those holding as many —, the parts before it neck
/// parts, every part under it the head's (a jaw, the eyes, a hat); a chain of one part the head.
fn neck_and_head(tree: &Tree<'_>, start: usize, into: &mut [Role]) {
    let mut chain = vec![start];
    while let Some(next) = chain.last().and_then(|&at| tree.highest(at)) {
        chain.push(next);
    }
    let head = (1..chain.len())
        .rev()
        .max_by_key(|&k| tree.parts[chain[k]].points.len())
        .unwrap_or(0);
    for &part in &chain[..head] {
        into[part] = Role::Neck;
    }
    tree.give(chain[head], Role::Head, into);
}

/// The chest's chains: the one reaching highest the neck and head, the two reaching farthest
/// across the arms, by the laws `laws`.
fn chest(tree: &Tree<'_>, chest: usize, laws: &RagdollLaws, into: &mut [Role]) {
    into[chest] = Role::Chest;
    let head = tree.highest(chest);
    if let Some(head) = head {
        neck_and_head(tree, head, into);
    }
    let mut arms: Vec<(f64, usize)> = tree.children[chest]
        .iter()
        .copied()
        .filter(|&c| Some(c) != head)
        .map(|c| (tree.across(c, chest), c))
        .collect();
    arms.sort_by(|a, b| b.0.total_cmp(&a.0));
    for &(_, arm) in arms.iter().take(2) {
        limb(tree, (&tree.chain(arm), true), laws, into);
    }
}

/// Whether `roles` make a body standing as a human, by the laws `laws`: a head, two thighs, two
/// upper arms — a segment counted once, however many parts it holds —, and a chest leaning less
/// than `uprightAngle` off the vertical through the pelvis.
fn standing(tree: &Tree<'_>, roles: &[Role], (pelvis, laws): (usize, &RagdollLaws)) -> bool {
    // A segment's first part: its parent part of another role.
    let first = |at: usize| tree.parts[at].parent.is_none_or(|p| roles[p] != roles[at]);
    let count = |role: Role| {
        (0..roles.len())
            .filter(|&at| roles[at] == role && first(at))
            .count()
    };
    // The lean's squared cosine, as `(1 + cos 2θ) / 2`: exactly a half at 45°.
    let least = (1.0 + cos(2.0 * laws.upright_angle.to_radians())) / 2.0;
    let chest = roles.iter().position(|&r| r == Role::Chest);
    let upright = chest.is_some_and(|chest| {
        let off = sub(tree.origin(chest), tree.origin(pelvis));
        let high = dot(off, UP);
        high * high > dot(off, off) * least
    });
    upright && count(Role::Head) >= 1 && count(Role::Thigh) == 2 && count(Role::UpperArm) == 2
}

/// The roles of `parts` by their tree alone, read by the laws `laws`.
pub(super) fn roles(bones: &[Bone], parts: &[Part], laws: &RagdollLaws) -> Vec<Role> {
    let tree = Tree::new(bones, parts);
    let mut roles = vec![Role::Other; parts.len()];
    // Parts are depth first from the root: the meeting nearest the root is the one least deep.
    let depth = |at: usize| std::iter::successors(Some(at), |&k| parts[k].parent).count();
    let meeting = (0..parts.len())
        .filter(|&at| tree.children[at].len() >= 3)
        .min_by_key(|&at| depth(at));
    let Some(pelvis) = meeting else {
        return roles;
    };
    roles[pelvis] = Role::Pelvis;
    let up = tree.highest(pelvis);
    let hip = tree.origin(pelvis)[1];
    let legs = tree.children[pelvis]
        .iter()
        .copied()
        .filter(|&c| Some(c) != up && tree.below[c].2 < hip);
    for &leg in tree.lowest_first(legs).iter().take(2) {
        limb(&tree, (&tree.chain(leg), false), laws, &mut roles);
    }
    let mut at = up;
    while let Some(part) = at {
        match tree.children[part].len() {
            0 => roles[part] = Role::Head,
            1 => roles[part] = Role::Spine,
            _ => chest(&tree, part, laws, &mut roles),
        }
        at = (tree.children[part].len() == 1).then(|| tree.children[part][0]);
    }
    match standing(&tree, &roles, (pelvis, laws)) {
        true => roles,
        false => animal::roles(&tree, pelvis, laws),
    }
}

#[cfg(test)]
mod tests;
