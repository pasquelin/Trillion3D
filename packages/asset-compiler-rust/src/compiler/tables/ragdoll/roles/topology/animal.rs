//! The roles of a creature's parts — a body whose tree is no person standing (`topology.rs`): a
//! quadruped, a bird, a dragon — by its tree alone. Its pelvis is the meeting nearest the root, as
//! a person's. Of its chains, the one holding the most vertices — a trunk, a neck and a head are
//! bulkier than a leg or a tail; the most parts where none holds any — is its trunk; of the
//! others, the two reaching lowest that stand on the ground (`legs`) its hind legs, and the
//! longest left that never branches its tail. The trunk is walked on from meeting to meeting,
//! each time through the chain holding the most vertices that is no limb's: at each meeting, the
//! two chains reaching farthest across from it, on either side of it and farther than it lies from
//! the pelvis, are its wings; at the first whose chains hold a pair standing on the ground, those
//! are its fore legs, and the walk ends. A limb's role is its whole subtree's — a toe, a dewclaw, a
//! feather's bone —; its trunk, its neck and its head are no person's: `other`, their joints a
//! part of no role's. A tree with no two hind legs, or more than `groundChains` chains on the
//! ground at its pelvis — a spider's, an insect's —, is no creature this reads: all `other`.
//!
//! A chain stands on the ground where its lowest joint lies under `groundedShare` of the pelvis's
//! height over the lowest joint of all (a quarter: a leg's paw, never a tail held up or a neck),
//! dropping from its first at least `legDrop` of how far it reaches across (half: a leg sprawled as
//! a lizard's, never a limb lying along the ground); `groundChains` (three) lets a tail or a head
//! rest on the ground beside two legs.
use super::super::super::names::Role;
use super::super::super::tree::Tree;
use crate::compiler::args::RagdollLaws;
use std::cmp::Reverse;
use trillion3d_math::vector::vecn::{dot, length, sub};

/// The legs among the chains `of`: the two reaching lowest of those standing on the ground — their
/// lowest joint under `ground`, dropping from their first at least the share `legDrop` of how far
/// they reach across from it —; none where fewer stand on it, or more than `groundChains`: a
/// spider's or an insect's many legs are no pair.
fn legs(tree: &Tree<'_>, of: &[usize], ground: f64, laws: &RagdollLaws) -> Option<[usize; 2]> {
    if of.len() < 2 {
        return None;
    }
    let drop = |c: usize| tree.origin(c)[1] - tree.below[c].2;
    let stands =
        |&c: &usize| tree.below[c].2 < ground && drop(c) >= laws.leg_drop * tree.across(c, c);
    let standing = tree.lowest_first(of.iter().copied().filter(stands));
    match standing[..] {
        [a, b, ..] if standing.len() <= laws.ground_chains as usize => Some([a, b]),
        _ => None,
    }
}

/// The wings among the chains `of` of the meeting `at`: the two reaching farthest across from it —
/// their farthest parts on either side of it —, each farther than `span`.
fn wings(tree: &Tree<'_>, of: &[usize], at: usize, span: f64) -> Option<[usize; 2]> {
    if of.len() < 2 {
        return None;
    }
    // Each chain's reach across, its farthest part and itself.
    let reach = |&c: &usize| {
        let (off, far) = tree.farthest(c, at);
        (off, far, c)
    };
    let mut across: Vec<(f64, usize, usize)> = of.iter().map(reach).collect();
    across.sort_by(|a, b| b.0.total_cmp(&a.0).then(a.2.cmp(&b.2)));
    let [(a, far_left, left), (b, far_right, right), ..] = across[..] else {
        return None;
    };
    let apart = dot(tree.level(far_left, at), tree.level(far_right, at)) < 0.0;
    (apart && a.min(b) > span).then_some([left, right])
}

/// The roles of the creature whose pelvis is `pelvis`, read by the laws `laws`; all `other` for a
/// tree with no two hind legs.
pub(super) fn roles(tree: &Tree<'_>, pelvis: usize, laws: &RagdollLaws) -> Vec<Role> {
    let mut roles = vec![Role::Other; tree.parts.len()];
    // Parts are depth first from the root: the first holds them all.
    let lowest = tree.below[0].2;
    let ground = lowest + laws.grounded_share * (tree.origin(pelvis)[1] - lowest);
    let chains = &tree.children[pelvis];
    let trunk = (chains.iter().copied())
        .max_by_key(|&c| (tree.bulk[c], tree.below[c].0, Reverse(c)));
    let rest: Vec<usize> = (chains.iter().copied())
        .filter(|&c| Some(c) != trunk)
        .collect();
    let Some(hind) = legs(tree, &rest, ground, laws) else {
        return roles;
    };
    for leg in hind {
        tree.give(leg, Role::HindLeg, &mut roles);
    }
    let tail = (rest.iter().copied())
        .filter(|&c| !hind.contains(&c) && !tree.forks[c])
        .max_by_key(|&c| (tree.below[c].0, Reverse(c)));
    if let Some(tail) = tail {
        tree.give(tail, Role::Tail, &mut roles);
    }
    // On along the trunk, its wings and its fore legs at the meetings on the way.
    let mut at = trunk;
    while let Some(meeting) = at {
        let chains = &tree.children[meeting];
        let fore = legs(tree, chains, ground, laws);
        for leg in fore.into_iter().flatten() {
            tree.give(leg, Role::ForeLeg, &mut roles);
        }
        let others: Vec<usize> = (chains.iter().copied())
            .filter(|c| !fore.is_some_and(|pair| pair.contains(c)))
            .collect();
        let span = length(sub(tree.origin(meeting), tree.origin(pelvis)));
        for wing in wings(tree, &others, meeting, span).into_iter().flatten() {
            tree.give(wing, Role::Wing, &mut roles);
        }
        // Its fore legs found, the walk ends: what is left is its neck and its head.
        at = match fore {
            Some(_) => None,
            None => (others.into_iter())
                .filter(|&c| roles[c] == Role::Other)
                .max_by_key(|&c| (tree.bulk[c], Reverse(c))),
        };
    }
    roles
}

#[cfg(test)]
mod tests;
