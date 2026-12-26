//! What the world roots' writer refuses (docs/FORMAT.md, World HLOD), `INVALID_WORLD_ROOTS`: a
//! hierarchy that loses a cluster or does not bound it, a group under its members' error, a chain
//! that turns back, a head whose bytes are not what its entry says, heads that overlap, and an
//! index page that does not hold its cells. Each a check of its own, over plain values: a world the
//! builders make passes them all, and one that does not is never published.
use super::cell_entry::{Entry, Reach};
use super::records::invalid;
use super::*;
use crate::compiler::tables::partition::HlodNode;
use trillion3d_page_codec::balls::NESTED_SLACK;
use trillion3d_page_codec::culling::CullingNode;

/// What a culling node must hold of a cluster or of a node under it.
#[derive(Clone, Copy, Debug)]
pub(super) struct Bounded {
    pub min: [f64; 3],
    pub max: [f64; 3],
    pub sphere: [f64; 4],
    pub min_error: f64,
    pub parent_error: f64,
}

/// How far past the union of two balls either may stand, in metres: the union keeps the larger one
/// when the other passes it by no more (`trillion3d_page_codec::balls`, `NESTED_SLACK`).
fn nested_slack() -> f64 {
    f64::from(NESTED_SLACK).sqrt()
}

/// The rounding a union of balls leaves, over the size of the numbers it adds: it is taken in `f32`
/// (`trillion3d_page_codec::balls`), a few operations a ball, so a ball far from the origin is off
/// by its distance's, not by its radius'.
const BALL_ROUNDING: f64 = 32.0 * f32::EPSILON as f64;

/// Whether ball `outer`, the union of `joined` balls, holds ball `inner`, one of them, to
/// `BALL_ROUNDING` and to the slack of each union on the way: one ball may slip past the next, and
/// that one past a third.
fn ball_holds(outer: &[f64; 4], inner: &[f64; 4], joined: usize) -> bool {
    let apart = (0..3).map(|k| (outer[k] - inner[k]).powi(2)).sum::<f64>();
    let size = outer.iter().fold(0.0, |most: f64, v| most.max(v.abs()));
    apart.sqrt() + inner[3] <= outer[3] + size * BALL_ROUNDING + joined as f64 * nested_slack()
}

/// What of `under` `node` does not bound: its box, its ball or its errors; none when it bounds all.
fn past(node: &CullingNode, under: &Bounded) -> Option<&'static str> {
    if !(0..3).all(|k| node.min[k] <= under.min[k] && node.max[k] >= under.max[k]) {
        return Some("box");
    }
    if !ball_holds(&node.sphere, &under.sphere, node.child_count) {
        return Some("ball");
    }
    let errors = node.min_error <= under.min_error && node.max_parent_error >= under.parent_error;
    (!errors).then_some("errors")
}

/// The culling `nodes` of HLOD cell `cell` over its `clusters`: refused when they name a node or a
/// cluster outside the cell, a node before its parent, a cluster in no leaf or in two, when one does
/// not bound what lies under it, or when they pass three times the clusters less one. A tree of `n`
/// leaves holds `2n - 1` nodes at most, two for one leaf (`build_culling_bvh`). Over `r` runs of one
/// actor's clusters (`actor_subtrees`), the tree over the runs holds `2r - 1`, and a run of `p`
/// clusters adds its own but its root, `2p - 1` at most: `2n + r - 1` in all, `r` at most `n`.
pub(super) fn check_nodes(cell: usize, nodes: &[CullingNode], clusters: &[Bounded]) -> Result<()> {
    let refuse = |what: String| Err(invalid(&format!("HLOD cell {cell}: {what}")));
    if nodes.len() >= 3 * clusters.len().max(1) || nodes.is_empty() != clusters.is_empty() {
        return refuse(format!("{} nodes over {}", nodes.len(), clusters.len()));
    }
    let (mut leaves, mut parents) = (vec![0u32; clusters.len()], vec![0u32; nodes.len()]);
    for (at, node) in nodes.iter().enumerate() {
        let inner = node.child_count > 0;
        let (first, count, end) = match inner {
            true => (node.first_child, node.child_count, nodes.len()),
            false => (node.first_cluster, node.cluster_count, clusters.len()),
        };
        if first + count > end || (inner && first <= at) {
            return refuse(format!("node {at} names {first}, outside its cell"));
        }
        for under in first..first + count {
            let bounded = match inner {
                true => {
                    parents[under] += 1;
                    let below = &nodes[under];
                    Bounded {
                        min: below.min,
                        max: below.max,
                        sphere: below.sphere,
                        min_error: below.min_error,
                        parent_error: below.max_parent_error,
                    }
                }
                false => {
                    leaves[under] += 1;
                    clusters[under]
                }
            };
            if let Some(what) = past(node, &bounded) {
                return refuse(format!("node {at} does not bound its content's {what}"));
            }
        }
    }
    if let Some(cluster) = leaves.iter().position(|&n| n != 1) {
        return refuse(format!("cluster {cluster} in {} leaves", leaves[cluster]));
    }
    match parents.iter().skip(1).position(|&n| n != 1) {
        Some(at) => refuse(format!("node {} has {} parents", at + 1, parents[at + 1])),
        None => Ok(()),
    }
}

/// Group `rank` of error `error`, refused under `member`, the largest error of a cluster it names.
pub(super) fn check_group(rank: usize, error: f64, member: f64) -> Result<()> {
    if error >= member {
        return Ok(());
    }
    Err(invalid(&format!(
        "group {rank} of error {error} under a member's {member}"
    )))
}

/// The chain `tree`: refused where a cell's parent does not come after it, so none loops.
pub(super) fn check_chain(tree: &[HlodNode]) -> Result<()> {
    for (cell, node) in tree.iter().enumerate() {
        if (node.parent).is_some_and(|parent| parent <= cell || parent >= tree.len()) {
            return Err(invalid(&format!("HLOD cell {cell} before its parent")));
        }
    }
    Ok(())
}

/// The heads of `entries` in the binary `bin`, in their cells' order: refused where one overlaps the
/// next, where the records it opens with state other counts than its entry, or where a cell of
/// clusters has no root bundle.
pub(super) fn check_heads(entries: &[Entry], bin: &[u8]) -> Result<()> {
    let mut end = 0;
    for entry in entries {
        let refuse = |what: &str| Err(invalid(&format!("HLOD cell {} {what}", entry.cell)));
        if entry.offset < end || entry.records > entry.head || entry.head > entry.bytes {
            return refuse("head overlaps another");
        }
        end = entry.offset + entry.bytes;
        if end > bin.len() {
            return refuse("head past the binary");
        }
        let word = |k: usize| {
            let at = entry.offset + 4 * k;
            u32::from_le_bytes(bin[at..at + 4].try_into().expect("a word")) as usize
        };
        if word(2) != entry.cell || (0..6).any(|k| word(3 + k) != entry.counts[k]) {
            return refuse("states other counts than its entry");
        }
        let [bundles, roots, clusters, _, _, rows] = entry.counts;
        if (roots == 0) != (clusters == 0) || (bundles == 0) != (clusters == 0 && rows == 0) {
            return refuse("has an actor of no root bundle and no row");
        }
    }
    Ok(())
}

/// What an index page or a slot says it reaches, `slot`: refused where its box or its range does not
/// hold `under`, what it lists.
pub(super) fn check_reach(slot: &Reach, under: &Reach) -> Result<()> {
    let holds = (0..3)
        .all(|k| slot.bounds[k] <= under.bounds[k] && slot.bounds[3 + k] >= under.bounds[3 + k]);
    if holds && slot.range >= under.range {
        return Ok(());
    }
    Err(invalid("an index page that does not hold its cells"))
}
