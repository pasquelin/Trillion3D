//! The coarse levels of a DAG: group, reduce, re-split, until one cluster is left
//! (`build::build_dag`), as many levels as that takes.
//!
//! Each level first grows the box its clusters have reached, over every level so far, which the
//! groups' locality order is laid on; it joins its clusters by their external edges
//! (`clusters::cluster_adjacency`), groups them, reduces every group on the pool, then lays the
//! clusters the reductions made in the order of their identities (`identity.rs`), each with its
//! external edges: that is the next level's order. A level of at most `DAG_GROUP_MAX` clusters is
//! one group: it joins nothing, so its clusters keep the external edges their own groups left them,
//! and the clusters its reduction makes are laid in the order it made them. A group no target size
//! re-splits (`solved.rs`) — one whose border a cut made of the mesh fills its children, among
//! others — keeps no group: its children are passed up as they are, laid among the clusters the
//! level made, to be grouped again at the next level or stand as roots, so no surface is ever left
//! drawn by nothing; a level whose every group stalls ends the DAG with its clusters as roots, as
//! does a level of one group whose border a cut made fills as many clusters as it holds
//! (`border::cut_clusters`): that border is never thinned.
mod kept;

use super::border::cut_clusters;
use super::*;
use kept::{keep, lay};
use trillion3d_math::geometry::aabb::extend_aabb_f32;

/// Where a climb starts: the clusters `current` the first level above reads, the groups already
/// kept and that level's rank, one past the highest of the levels the clusters lie at.
pub(super) struct Climb {
    pub current: Vec<usize>,
    pub groups: Vec<DagGroup>,
    pub first_level: usize,
}

/// Builds every level above the level-0 clusters `dag`, their `identities` and their external
/// edges `outer` (`clusters.rs`), which index the source's `positions` through its `indices` as
/// the build read them, `welds` their welds and `grown` the source's arrays as the build reads
/// them, none when they are the source's own (`input::finished`); `triangle_source` the source
/// rank of each of those triangles, which `DagBuild` hands on with them.
pub(super) fn coarsen(
    source: (&[f32], DagAttributes, Vec<u32>, Vec<u32>),
    state: (welds::Welds, Option<Grown>),
    level0: (Vec<DagCluster>, Vec<u64>, Vec<Vec<u8>>),
    settings: DagSettings<'_>,
    checkpoint: &(dyn Fn() -> Result<()> + Sync),
) -> Result<DagBuild> {
    let climb = Climb {
        current: (0..level0.0.len()).collect(),
        groups: Vec::new(),
        first_level: 1,
    };
    coarsen_from(source, state, level0, climb, settings, checkpoint)
}

/// `coarsen` over the clusters `climb` names among `dag`, whose `outer` edges are one list each, in
/// its order: the clusters below them are the DAG's already, their `identities` all given. An
/// assembly climbs over the clusters of its own level 0 and the roots of its instances
/// (`assembly.rs`).
pub(super) fn coarsen_from(
    (positions, attributes, indices, triangle_source): (&[f32], DagAttributes, Vec<u32>, Vec<u32>),
    (mut welds, mut grown): (welds::Welds, Option<Grown>),
    (mut dag, mut identities, mut outer): (Vec<DagCluster>, Vec<u64>, Vec<Vec<u8>>),
    climb: Climb,
    settings: DagSettings<'_>,
    checkpoint: &(dyn Fn() -> Result<()> + Sync),
) -> Result<DagBuild> {
    let mut tallies: Vec<GroupTally> = Vec::new();
    let mut stalls: Vec<DagStall> = Vec::new();
    let Climb {
        mut current,
        groups: mut reductions_kept,
        first_level,
    } = climb;
    // The box every level's clusters have reached so far.
    let mut reached = ([f32::INFINITY; 3], [f32::NEG_INFINITY; 3]);
    for level in first_level.. {
        checkpoint()?;
        if current.len() < 2 {
            break;
        }
        let one_group = current.len() <= DAG_GROUP_MAX;
        let source = (positions, attributes);
        let of = (&dag[..], &identities[..], &current[..]);
        let (reads, frame) = ((&mut outer[..], &welds), (&mut reached, settings.rules));
        let reduced = reduce_level(of, reads, (&grown, source), frame, checkpoint)?;
        let Some((groups, reductions, base)) = reduced else {
            break;
        };
        let (tally, made, passed) = keep(
            (level, &groups, reductions),
            (&mut dag, &current),
            (&mut reductions_kept, &mut stalls),
            |placed, clusters| Grown::place(&mut grown, source, &mut welds, placed, clusters, base),
        );
        tallies.push(tally);
        // A level whose every group stalled has no coarser level to make: its clusters stay the
        // DAG's roots, so the DAG never ends with none.
        if made.is_empty() {
            break;
        }
        (current, outer) = lay(
            (made, passed, one_group),
            (&current, &mut outer, level),
            (&mut dag, &mut identities, &mut reductions_kept),
        );
    }
    Ok(DagBuild {
        clusters: dag,
        groups: reductions_kept,
        tallies,
        stalls,
        grown,
        indices,
        triangle_source,
    })
}

/// A level reduced (`reduce_level`): its groups, the reduction of each, and its vertex count.
type ReducedLevel = (Vec<Vec<usize>>, Vec<GroupReduction>, u32);

/// A level's groups and their reductions, and its vertex count: over the clusters `current` names
/// among `dag`, their `identities` and external edges `outer` — which a level of several groups
/// rewrites as it joins them (`cluster_adjacency`) —, the level's `welds` and the vertices `grown`
/// so far over the `source`'s, under `rules`, each cluster's box grown into those every level has
/// `reached`. None for a level of one group whose border a cut made fills as many clusters as it
/// holds: it ends the DAG, its clusters the roots — a coarser one would merge positions of that
/// border, each mesh cut apart its own way, a crack between them (`border::cut_clusters`).
fn reduce_level(
    (dag, identities, current): (&[DagCluster], &[u64], &[usize]),
    (outer, welds): (&mut [Vec<u8>], &welds::Welds),
    (grown, source): (&Option<Grown>, (&[f32], DagAttributes)),
    (reached, rules): (&mut ([f32; 3], [f32; 3]), SolveRules),
    checkpoint: &(dyn Fn() -> Result<()> + Sync),
) -> Result<Option<ReducedLevel>> {
    let lists: Vec<&[u32]> = current
        .iter()
        .map(|&id| dag[id].indices.as_slice())
        .collect();
    // The level reads the vertices placed so far; placing its own waits for every reduction.
    let (positions, carried) = Grown::level(grown, source.0, source.1);
    let boxes = reach(positions, &lists, reached);
    let one_group = current.len() <= DAG_GROUP_MAX;
    let corners = lists.iter().flat_map(|list| list.iter().copied());
    if one_group && cut_clusters(welds.cut(), positions, corners, |_| ()) >= current.len() {
        return Ok(None);
    }
    let adjacency_by_slot = match one_group {
        true => Vec::new(),
        false => {
            let _t = Timer::new(Phase::Adjacency);
            cluster_adjacency(&lists, outer, welds.weld())
        }
    };
    let sources: Vec<Option<usize>> = current.iter().map(|&id| dag[id].source).collect();
    let groups = {
        let _t = Timer::new(Phase::Grouping);
        group_clusters(&boxes, *reached, &sources, &adjacency_by_slot)
    };
    let weighted = DagAttributes { carried: &carried }.weighted();
    let input = welds.input(positions, &carried, &weighted, rules);
    let edges = (&groups[..], &outer[..]);
    let reductions = reduce_groups(&input, (dag, identities, current), edges, checkpoint)?;
    Ok(Some((groups, reductions, (positions.len() / 3) as u32)))
}

/// The box of each cluster of `lists` over `positions`, each grown into the box every level's
/// clusters have `reached`.
fn reach(
    positions: &[f32],
    lists: &[&[u32]],
    reached: &mut ([f32; 3], [f32; 3]),
) -> Vec<([f32; 3], [f32; 3])> {
    let boxes: Vec<([f32; 3], [f32; 3])> = (lists.par_iter())
        .map(|list| cluster_box(positions, list))
        .collect();
    for &(low, high) in &boxes {
        extend_aabb_f32(&mut reached.0, &mut reached.1, low);
        extend_aabb_f32(&mut reached.0, &mut reached.1, high);
    }
    boxes
}

/// The reductions of a level's `groups` on the pool, each over `input`: per group, the slots of
/// its clusters among those `current` names in `dag`, with their `identities` and their external
/// edges `outer`.
fn reduce_groups(
    input: &GroupReductionInput,
    (dag, identities, current): (&[DagCluster], &[u64], &[usize]),
    (groups, outer): (&[Vec<usize>], &[Vec<u8>]),
    checkpoint: &(dyn Fn() -> Result<()> + Sync),
) -> Result<Vec<GroupReduction>> {
    groups
        .par_iter()
        .map(|group| -> Result<GroupReduction> {
            checkpoint()?;
            let children: Vec<&DagCluster> =
                group.iter().map(|&slot| &dag[current[slot]]).collect();
            let edges: Vec<&[u8]> = group.iter().map(|&slot| &outer[slot][..]).collect();
            let identity = identity::of_group(group.iter().map(|&slot| identities[current[slot]]));
            reduce_group(input, &children, &edges, identity)
        })
        .collect()
}
