//! The roles the tree of parts gives when the names give none: the pelvis is the part nearest the
//! root where three chains or more meet; of its chains the one reaching highest goes up, through
//! spine parts, to the chest, where it splits again, and on through the neck to the head, of that
//! chain of highest children the part past its first holding the most vertices, every part under
//! it the head's (a jaw, the eyes, a hat); the two of the pelvis's other chains that reach lowest
//! are the legs, the chest's two that reach farthest across the arms. A limb's segments by their
//! lengths, never by a part's rank along it, so a twist part does not shift them: an arm's first
//! part a clavicle (`other`) when shorter than half the rest and lying near the chest's up axis,
//! across toward the shoulder (`MIDLINE`); a leg's foot its first part past the second turned 25°
//! or more off the vertical, an arm's hand its first part past the second where the chain turns
//! 45° or more (a prop held, a bent wrist), either past where a bent knee or elbow turns it
//! (`END_REACH`), or where the chain splits into fingers past the elbow (`SPLIT_REACH`), else an
//! arm's first part `END_REACH` of the way to its fingertips (a finger in line with its hand),
//! else the last; the knee or
//! the elbow the joint between nearest the share of the way to the ankle or the wrist a thigh or
//! an upper arm takes of a human limb (`LEG_SHARE`, `ARM_SHARE`); each segment's parts its role,
//! every part under a foot or a hand — a toe, a finger, a prop — the foot's or the hand's. Human
//! roles only for a body standing as one — a head, two thighs, two upper arms, each segment
//! counted once however many parts it holds, and a chest higher above the pelvis than it lies
//! beside it —: a tree with no such meeting or body (a dog, a spider, a body lying down) is no
//! human, every part `other`.
use super::super::names::Role;
use super::super::select::Part;
use super::super::skinned::Bone;
use super::UP;
use tree::Tree;
use trillion3d_math::vector::vecn::{dot, length, sub};

mod tree;

/// The share of the hip-to-ankle length the thigh takes: 0.245 of the height for the thigh and
/// 0.246 for the shank (Drillis and Contini 1966, after Winter's *Biomechanics and Motor Control
/// of Human Movement*, 2009, fig. 4.1).
const LEG_SHARE: f64 = 0.5;
/// The share of the shoulder-to-wrist length the upper arm takes: 0.186 of the height for the
/// upper arm and 0.146 for the forearm (Drillis and Contini, as `LEG_SHARE`).
const ARM_SHARE: f64 = 0.56;
/// The cosine of the angle off the vertical past which a leg's part is its foot: 25°.
const FOOT_TURN: f64 = 0.906_307_787_036_649_9;
/// The cosine of the turn along an arm at which a part is its hand: 45°.
const HAND_TURN: f64 = std::f64::consts::FRAC_1_SQRT_2;
/// The least share of the way along a limb's chain a foot's or a hand's joint lies at where it
/// turns, past where a knee or an elbow bent at rest turns it and short of a human ankle (0.87 of
/// the way to the toes) or wrist (0.75 of the way to the fingertips; Drillis and Contini, as
/// `LEG_SHARE`).
const END_REACH: f64 = 0.7;
/// The least share of the way along an arm's chain a hand's joint lies at where the chain splits
/// into fingers: half the way, past the elbow (0.42 of the way to the fingertips) and short of
/// the wrist (0.75; Drillis and Contini, as `LEG_SHARE`), however long the fingers kept.
const SPLIT_REACH: f64 = 0.5;
/// The most a clavicle's joint lies across the chest's up axis toward the shoulder, a share of how
/// far the upper arm's lies: 0.15 to 0.35 on rigs, where an upper arm's lies 0.55 or more of its
/// twist part's; a clavicle drawn from the sternum lies in front of the axis, never across.
const MIDLINE: f64 = 0.5;

/// The rank along a limb's `chain` of its foot or its hand, an arm's when `arm`, `reach` how far
/// along the chain each part's joint lies: a leg's first part past its second turned off the
/// vertical past its knee; an arm's first where it splits into fingers past its elbow or turns to
/// a prop held or a bent hand past where a bent elbow turns it, else its first that far along to
/// its fingertips (a finger in line with its hand); else the last.
fn foot_or_hand(tree: &Tree<'_>, chain: &[usize], arm: bool, reach: &[f64]) -> usize {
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
        let off_vertical = |k: usize| {
            let d = direction(k);
            dot(d, UP).abs() < FOOT_TURN * length(d)
        };
        return (2..chain.len())
            .find(|&k| past(k, END_REACH, reach[last]) && off_vertical(k))
            .unwrap_or(last);
    }
    // Where the chain turns to a prop held or a bent hand, past where a bent elbow turns it, or
    // splits into fingers past the elbow.
    let wrist = |k: usize| {
        let before = sub(tree.origin(chain[k]), tree.origin(chain[k - 1]));
        let after = direction(k);
        let turns = dot(before, after) < HAND_TURN * length(before) * length(after);
        let splits = tree.children[chain[k]].len() >= 2;
        (turns && past(k, END_REACH, reach[last])) || (splits && past(k, SPLIT_REACH, reach[last]))
    };
    // How far past the last joint its vertices reach: a hand's fingertips.
    let tip = chain[last];
    let beyond = (tree.parts[tip].points.iter())
        .map(|&p| length(sub(p, tree.origin(tip))))
        .fold(0.0, f64::max);
    (2..last)
        .find(|&k| wrist(k))
        .or_else(|| (2..last).find(|&k| past(k, END_REACH, reach[last] + beyond)))
        .unwrap_or(last)
}

/// The roles along a limb's `chain` from the body, an arm's when `arm`, by its segments' lengths;
/// every part under its foot or its hand the foot's or the hand's.
fn limb(tree: &Tree<'_>, chain: &[usize], arm: bool, into: &mut [Role]) {
    // The distance between the joints of parts `a` and `b`.
    let gap = |a: usize, b: usize| length(sub(tree.origin(b), tree.origin(a)));
    // How far a part's joint lies across the up axis of the part the limb hangs from, toward the
    // limb's second part's.
    let body = tree.parts[chain[0]].parent.unwrap_or(chain[0]);
    let across = |at: usize| dot(tree.level(at, body), tree.level(chain[1], body));
    let clavicle = arm
        && chain.len() >= 3
        && 2.0 * gap(chain[0], chain[1]) < gap(chain[1], chain[chain.len() - 1])
        && across(chain[0]) < MIDLINE * across(chain[1]);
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
    // How far along the chain each part's joint lies.
    let steps = chain.windows(2).scan(0.0, |sum, pair| {
        *sum += gap(pair[0], pair[1]);
        Some(*sum)
    });
    let reach: Vec<f64> = std::iter::once(0.0).chain(steps).collect();
    let foot = foot_or_hand(tree, chain, arm, &reach);
    let aim = reach[foot] * if arm { ARM_SHARE } else { LEG_SHARE };
    let middle = (1..foot)
        .min_by(|&a, &b| (reach[a] - aim).abs().total_cmp(&(reach[b] - aim).abs()))
        .unwrap_or(1);
    for (k, &at) in chain.iter().enumerate().take(foot) {
        into[at] = if k < middle { upper } else { lower };
    }
    for at in tree.subtree(chain[foot]) {
        into[at] = end;
    }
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
    for part in tree.subtree(chain[head]) {
        into[part] = Role::Head;
    }
}

/// The chest's chains: the one reaching highest the neck and head, the two reaching farthest
/// across the arms.
fn chest(tree: &Tree<'_>, chest: usize, into: &mut [Role]) {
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
        limb(tree, &tree.chain(arm), true, into);
    }
}

/// Whether `roles` make a body standing as a human: a head, two thighs, two upper arms — a
/// segment counted once, however many parts it holds —, and a chest standing higher above the
/// pelvis than it lies beside it.
fn standing(tree: &Tree<'_>, roles: &[Role], pelvis: usize) -> bool {
    // A segment's first part: its parent part of another role.
    let first = |at: usize| tree.parts[at].parent.is_none_or(|p| roles[p] != roles[at]);
    let count = |role: Role| {
        (0..roles.len())
            .filter(|&at| roles[at] == role && first(at))
            .count()
    };
    let chest = roles.iter().position(|&r| r == Role::Chest);
    let upright = chest.is_some_and(|chest| {
        let off = sub(tree.origin(chest), tree.origin(pelvis));
        let high = dot(off, UP);
        high * high > dot(off, off) - high * high
    });
    upright && count(Role::Head) >= 1 && count(Role::Thigh) == 2 && count(Role::UpperArm) == 2
}

/// The roles of `parts` by their tree alone.
pub(super) fn roles(bones: &[Bone], parts: &[Part]) -> Vec<Role> {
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
    let mut legs: Vec<(f64, usize)> = legs.map(|c| (tree.below[c].2, c)).collect();
    legs.sort_by(|a, b| a.0.total_cmp(&b.0).then(a.1.cmp(&b.1)));
    for &(_, leg) in legs.iter().take(2) {
        limb(&tree, &tree.chain(leg), false, &mut roles);
    }
    let mut at = up;
    while let Some(part) = at {
        match tree.children[part].len() {
            0 => roles[part] = Role::Head,
            1 => roles[part] = Role::Spine,
            _ => chest(&tree, part, &mut roles),
        }
        at = (tree.children[part].len() == 1).then(|| tree.children[part][0]);
    }
    match standing(&tree, &roles, pelvis) {
        true => roles,
        false => vec![Role::Other; parts.len()],
    }
}

#[cfg(test)]
mod tests;
