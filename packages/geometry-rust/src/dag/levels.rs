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
pub(super) mod written;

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

impl Climb {
    /// The climb over every one of `count` level-0 clusters, from level 1.
    pub(super) fn above(count: usize) -> Self {
        Self {
            current: (0..count).collect(),
            groups: Vec::new(),
            first_level: 1,
        }
    }
}

/// Builds every level above the clusters `climb` names among `dag`, their `identities` and their
/// external edges `outer` (`clusters.rs`), one list each, in its order — the clusters below them
/// are the DAG's already —, which index the source's `positions` through its `indices` as the
/// build read them, `welds` their welds and `grown` the source's arrays as the build reads them,
/// none when they are the source's own (`input::finished`); `triangle_source` the source rank of
/// each of those triangles, which `DagBuild` hands on with them. An assembly climbs over the
/// clusters of its own level 0 and the roots of its instances (`assembly.rs`).
pub(super) fn coarsen_from(
    (positions, attributes, indices, triangle_source): (&[f32], DagAttributes, Vec<u32>, Vec<u32>),
    state: (welds::Welds, Option<Grown>),
    level0: (Vec<DagCluster>, Vec<u64>, Vec<Vec<u8>>),
    climb: Climb,
    settings: DagSettings<'_>,
    checkpoint: &(dyn Fn() -> Result<()> + Sync),
) -> Result<DagBuild> {
    let mut climber = Climber::new(state, level0, climb, settings.rules);
    climber.climb((positions, attributes), checkpoint)?;
    Ok(climber.built(indices, triangle_source))
}

/// The groups of the level a climb stands at, planned (`Climber::plan`): each one's slots among
/// the level's clusters, and the level's vertex count, which the vertices its reductions place
/// follow.
struct Planned {
    groups: Vec<Vec<usize>>,
    base: u32,
    one_group: bool,
}

/// A climb under way, one level at a time: the level planned (`plan`) — its groups made —, any of
/// its groups reduced (`reduce`), by this climber or another of the same source and the same
/// steps, then every reduction taken in the groups' order (`take`), which lays the next level. Two
/// climbers given the same reductions stand in the same state, whoever reduced each: a cut whose
/// groups several threads reduce builds the bytes one thread builds (`runtime::shared`).
pub(crate) struct Climber {
    welds: welds::Welds,
    grown: Option<Grown>,
    dag: Vec<DagCluster>,
    identities: Vec<u64>,
    outer: Vec<Vec<u8>>,
    current: Vec<usize>,
    kept: Vec<DagGroup>,
    tallies: Vec<GroupTally>,
    stalls: Vec<DagStall>,
    /// The box every level's clusters have reached so far.
    reached: ([f32; 3], [f32; 3]),
    level: usize,
    rules: SolveRules,
    planned: Option<Planned>,
    ended: bool,
}

impl Climber {
    /// The climb over `level0` from where `climb` starts, its reductions under `rules`.
    pub(super) fn new(
        (welds, grown): (welds::Welds, Option<Grown>),
        (dag, identities, outer): (Vec<DagCluster>, Vec<u64>, Vec<Vec<u8>>),
        climb: Climb,
        rules: SolveRules,
    ) -> Self {
        Self {
            welds,
            grown,
            dag,
            identities,
            outer,
            current: climb.current,
            kept: climb.groups,
            tallies: Vec::new(),
            stalls: Vec::new(),
            reached: ([f32::INFINITY; 3], [f32::NEG_INFINITY; 3]),
            level: climb.first_level,
            rules,
            planned: None,
            ended: false,
        }
    }

    /// Plans the next level over `source` (`plan_next`), `checkpoint` asked first unless the climb
    /// ended.
    pub(crate) fn plan(
        &mut self,
        source: (&[f32], DagAttributes),
        checkpoint: &(dyn Fn() -> Result<()> + Sync),
    ) -> Result<Option<usize>> {
        if !self.ended {
            checkpoint()?;
        }
        Ok(self.plan_next(source))
    }

    /// Plans the next level over `source`: its groups made, their count returned; none once the
    /// climb ended — fewer than two clusters left, a level of one group whose border a cut made
    /// fills its clusters (`reduce_level`), or a level whose every group stalled (`take`).
    pub(crate) fn plan_next(&mut self, source: (&[f32], DagAttributes)) -> Option<usize> {
        if self.ended {
            return None;
        }
        let planned = if self.current.len() < 2 {
            None
        } else {
            let of = (&self.dag[..], &self.current[..]);
            let reads = (&mut self.outer[..], &self.welds);
            plan_level(of, reads, (&self.grown, source), &mut self.reached)
        };
        let count = planned.as_ref().map(|planned| planned.groups.len());
        self.ended = planned.is_none();
        self.planned = planned;
        count
    }

    /// The reductions of the planned level's groups `slots` names, in that order, over `source`
    /// (`reduce_groups`).
    pub(super) fn reduce(
        &self,
        source: (&[f32], DagAttributes),
        slots: &[usize],
        checkpoint: &(dyn Fn() -> Result<()> + Sync),
    ) -> Result<Vec<GroupReduction>> {
        let planned = self
            .planned
            .as_ref()
            .ok_or_else(|| invalid("no level is planned"))?;
        let (positions, carried) = Grown::level(&self.grown, source.0, source.1);
        let weighted = DagAttributes { carried: &carried }.weighted();
        let input = self.welds.input(positions, &carried, &weighted, self.rules);
        let groups: Vec<&[usize]> = slots.iter().map(|&g| &planned.groups[g][..]).collect();
        let of = (&self.dag[..], &self.identities[..], &self.current[..]);
        reduce_groups(&input, of, (&groups, &self.outer), checkpoint)
    }

    /// Takes the `reductions` of every group of the planned level, in the groups' order: the
    /// groups kept, the vertices they placed grown over `source`, the next level laid.
    pub(super) fn take(
        &mut self,
        source: (&[f32], DagAttributes),
        reductions: Vec<GroupReduction>,
    ) {
        let Some(Planned {
            groups,
            base,
            one_group,
        }) = self.planned.take()
        else {
            return;
        };
        let (grown, welds) = (&mut self.grown, &mut self.welds);
        let (tally, made, passed) = keep(
            (self.level, &groups, reductions),
            (&mut self.dag, &self.current),
            (&mut self.kept, &mut self.stalls),
            |placed, clusters| Grown::place(grown, source, welds, placed, clusters, base),
        );
        self.tallies.push(tally);
        // A level whose every group stalled has no coarser level to make: its clusters stay the
        // DAG's roots, so the DAG never ends with none.
        if made.is_empty() {
            self.ended = true;
            return;
        }
        (self.current, self.outer) = lay(
            (made, passed, one_group),
            (&self.current, &mut self.outer, self.level),
            (&mut self.dag, &mut self.identities, &mut self.kept),
        );
        self.level += 1;
    }

    /// The reductions of the planned level's groups `slots` names, written one after the other
    /// (`written.rs`): what another climber of the same source takes (`take_written`).
    pub(crate) fn reduce_written(
        &self,
        source: (&[f32], DagAttributes),
        slots: &[usize],
    ) -> Result<Vec<u8>> {
        let mut out = Vec::new();
        for reduction in self.reduce(source, slots, &|| Ok(()))? {
            written::write(&reduction, &mut out);
        }
        Ok(out)
    }

    /// Takes the reductions of every group of the planned level, written in the groups' order
    /// (`reduce_written`), as `take` does; `Err`, and nothing taken, for bytes that do not hold
    /// one reduction per group.
    pub(crate) fn take_written(
        &mut self,
        source: (&[f32], DagAttributes),
        bytes: &[u8],
    ) -> Result<()> {
        let reductions = written::read_all(bytes)?;
        let groups = self
            .planned
            .as_ref()
            .map_or(0, |planned| planned.groups.len());
        if reductions.len() != groups {
            return Err(invalid("a level is taken whole, one reduction per group"));
        }
        self.take(source, reductions);
        Ok(())
    }

    /// Every level left climbed over `source`, each level's groups reduced on the pool.
    pub(super) fn climb(
        &mut self,
        source: (&[f32], DagAttributes),
        checkpoint: &(dyn Fn() -> Result<()> + Sync),
    ) -> Result<()> {
        while let Some(count) = self.plan(source, checkpoint)? {
            let all: Vec<usize> = (0..count).collect();
            let reductions = self.reduce(source, &all, checkpoint)?;
            self.take(source, reductions);
        }
        Ok(())
    }

    /// Whether every level is built: `plan` found none left.
    pub(crate) fn ended(&self) -> bool {
        self.ended
    }

    /// The DAG the climb built, over the source's `indices` as read and their `triangle_source`.
    pub(crate) fn built(self, indices: Vec<u32>, triangle_source: Vec<u32>) -> DagBuild {
        DagBuild {
            clusters: self.dag,
            groups: self.kept,
            tallies: self.tallies,
            stalls: self.stalls,
            grown: self.grown,
            indices,
            triangle_source,
        }
    }
}

/// A level's groups, planned over the clusters `current` names among `dag` and their external
/// edges `outer` — which a level of several groups rewrites as it joins them
/// (`cluster_adjacency`) —, the level's `welds` and the vertices `grown` so far over the
/// `source`'s, each cluster's box grown into those every level has `reached`. None for a level of
/// one group whose border a cut made fills as many clusters as it holds: it ends the DAG, its
/// clusters the roots — a coarser one would merge positions of that border, each mesh cut apart
/// its own way, a crack between them (`border::cut_clusters`).
fn plan_level(
    (dag, current): (&[DagCluster], &[usize]),
    (outer, welds): (&mut [Vec<u8>], &welds::Welds),
    (grown, source): (&Option<Grown>, (&[f32], DagAttributes)),
    reached: &mut ([f32; 3], [f32; 3]),
) -> Option<Planned> {
    let lists: Vec<&[u32]> = current
        .iter()
        .map(|&id| dag[id].indices.as_slice())
        .collect();
    // The level reads the vertices placed so far; placing its own waits for every reduction.
    let (positions, _) = Grown::level(grown, source.0, source.1);
    let boxes = reach(positions, &lists, reached);
    let one_group = current.len() <= DAG_GROUP_MAX;
    let corners = lists.iter().flat_map(|list| list.iter().copied());
    if one_group && cut_clusters(welds.cut(), positions, corners, |_| ()) >= current.len() {
        return None;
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
    Some(Planned {
        groups,
        base: (positions.len() / 3) as u32,
        one_group,
    })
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

/// The reductions of `groups` of a level on the pool, each over `input`: per group, the slots of
/// its clusters among those `current` names in `dag`, with their `identities` and their external
/// edges `outer`.
fn reduce_groups(
    input: &GroupReductionInput,
    (dag, identities, current): (&[DagCluster], &[u64], &[usize]),
    (groups, outer): (&[&[usize]], &[Vec<u8>]),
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
