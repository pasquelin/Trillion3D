//! Which of its limb's three hinges each part of a creature's wing or leg is (`anatomy::Hinge`) —
//! its root (a hip, a shoulder), its middle (a stifle, an elbow), its lower (a hock, a carpus, an
//! ankle, a wrist) —, read from the limb's own geometry at rest: where its chain bends and which
//! way, its bones' lengths, the part it stands on. Never from a part's rank along it, from how many
//! parts it holds or from a share of its height: a rig's scapula, paw, toes, dewclaw, pastern or
//! hoof shift no hinge, and are none of them, on a paw, a hoof or a bird's foot alike.
//!
//! 1. The hinges lie on the limb's main chain (`Tree::chain` through the limb's own links): from
//!    its first part, each step to the child holding the most parts. A part off it (a dewclaw, a
//!    side toe, a feather's bone) is none.
//! 2. A leg's lie no lower than the first part of its chain reaching its lowest point, the part it
//!    stands on (a metatarsus, a hoof, a bird's tarsus); the parts past it run along the ground,
//!    toes. A wing's lie anywhere along its chain.
//! 3. A standing leg's middle, as a folded wing's, rests bent toward the way its flexion turns it
//!    (`anatomy::range`: a stifle and a bird's knee back, an elbow forward) by `bentAngle` (a
//!    degree; a straight joint drawn with noise is not): each joint so bent is
//!    a middle the limb may have, its root the nearest joint above it bent against that way (where
//!    a scapula meets the humerus) else the chain's first, its lower the joint right after it,
//!    where its one bone ends (a tibia, a forearm, a tibiotarsus). Of those, the middle whose two
//!    bones, root to middle and middle to lower, are nearest one length: a femur and a tibia, a
//!    humerus and a forearm, never a cannon and a pastern; the nearer the body of those as even.
//!    Where no joint is so bent (a limb drawn straight), every joint is such a middle.
//! 4. A chain of two parts to its end has a root and a middle, of one a root.
use super::anatomy::{range, Hinge};
use super::names::Role;
use super::roles::{along, Body, UP};
use super::select::Part;
use super::skinned::Bone;
use super::tree::Tree;
use crate::compiler::args::RagdollLaws;
use trillion3d_math::vector::vec3::unit;
use trillion3d_math::vector::vecn::{dot, sub};

/// Each part's hinge along its wing or leg, by the laws `laws`; none for any other part.
pub(super) fn hinges(
    bones: &[Bone],
    parts: &[Part],
    body: &Body,
    laws: &RagdollLaws,
) -> Vec<Option<Hinge>> {
    let tree = Tree::linked(bones, parts, |p, c| body.alike(p, c));
    // How far a joint at least turns its chain toward a way to be bent that way at rest, a small
    // turn's share of a radian toward it.
    let bent = laws.bent_angle.to_radians();
    let mut hinges = vec![None; parts.len()];
    for first in 0..parts.len() {
        let role = body.roles[first];
        if !role.hinged() || parts[first].parent.is_some_and(|p| body.alike(p, first)) {
            continue;
        }
        let chain = tree.chain(first);
        let joints: Vec<[f64; 3]> = chain.iter().map(|&at| tree.origin(at)).collect();
        let end = match role {
            Role::Wing => chain.len(),
            _ => stands(parts, &chain, &joints),
        };
        let flexes = range(role, Some(Hinge::Middle), laws)
            .toward
            .way(body.facing, None);
        let ranks = placed(&joints[..end], (flexes, bent));
        for (k, hinge) in ranks
            .into_iter()
            .zip([Hinge::Root, Hinge::Middle, Hinge::Lower])
        {
            if let Some(k) = k {
                hinges[chain[k]] = Some(hinge);
            }
        }
    }
    hinges
}

/// How many parts of a leg's `chain`, its joints `joints`, it stands on the ground through: up to
/// the first reaching the chain's lowest point, of its vertices and its joint.
fn stands(parts: &[Part], chain: &[usize], joints: &[[f64; 3]]) -> usize {
    let low = |k: usize| {
        let points = parts[chain[k]].points.iter().map(|&p| dot(p, UP));
        points.fold(dot(joints[k], UP), f64::min)
    };
    let lows: Vec<f64> = (0..chain.len()).map(low).collect();
    let lowest = lows.iter().copied().fold(f64::INFINITY, f64::min);
    lows.iter()
        .position(|&l| l <= lowest)
        .map_or(chain.len(), |k| k + 1)
}

/// The ranks along a limb's chain, its joints `joints` down to where it stands, of its root, its
/// middle and its lower hinge, its middle flexing toward `way`, a joint turning `bent` radians
/// that way or the other bent.
fn placed(joints: &[[f64; 3]], (way, bent): ([f64; 3], f64)) -> [Option<usize>; 3] {
    let end = joints.len();
    if end < 3 {
        return [Some(0), (end >= 2).then_some(1), None];
    }
    // How far the chain turns toward `way` at each joint, from its bone in to its bone out; 0 at
    // its ends.
    let turn = |k: usize| {
        let into = unit(sub(joints[k], joints[k - 1]));
        let out = unit(sub(joints[k + 1], joints[k]));
        into.zip(out).map_or(0.0, |(a, b)| dot(sub(b, a), way))
    };
    let bend: Vec<f64> = (0..end)
        .map(|k| if k == 0 || k + 1 == end { 0.0 } else { turn(k) })
        .collect();
    // A middle's root: the nearest joint above it bent against `way`, else the chain's first.
    let root = |j: usize| (1..j).rev().find(|&k| bend[k] <= -bent).unwrap_or(0);
    let reach = along(joints.iter().copied());
    // How far from one length a middle's two bones are: 0 as long.
    let uneven = |j: usize| {
        let (a, b) = (reach[j] - reach[root(j)], reach[j + 1] - reach[j]);
        (a - b).abs() / (a + b).max(f64::MIN_POSITIVE)
    };
    let any_bent = (1..end - 1).any(|j| bend[j] >= bent);
    let middle = (1..end - 1)
        .filter(|&j| !any_bent || bend[j] >= bent)
        .map(|j| (uneven(j), j))
        .min_by(|a, b| a.0.total_cmp(&b.0))
        .map_or(1, |(_, j)| j);
    [Some(root(middle)), Some(middle), Some(middle + 1)]
}
