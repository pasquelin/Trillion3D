//! The world's jobs: every actor of every level, each job reading its cell's original objects
//! alone, never another job's result; a job the compile cache keeps read back, never built.
use super::super::merge::WorldDag;
use super::super::pages::encode_pages;
use super::super::place::{conform, empty, triangles};
use super::super::voxels;
use super::actors::{
    approximated_actor, merged_actors, merged_bytes, simplified_actor, simplified_bytes,
};
use super::instanced::ActorRows;
use super::keys::JobCell;
use super::measures::{gathered, working_bytes, Failure, Measures};
use super::plan::{Plan, Prepared};
use super::*;
use crate::compiler::budget::admission::{alone, run_admitted, Admitted, Done, Room};
use crate::compiler::tables::partition::HlodNode;
use crate::hlod::flatten::Recipe;
use crate::HlodLayer;
use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering};
use std::time::Instant;

/// The bytes the job making the actors of a cell holds: its recipe's, and, where its layer allows
/// one, the field of its actors, built with them from their triangles (`fields::working_bytes`).
fn job_bytes(
    instances: &[Instance],
    (recipe, hlod, families): (Recipe, &HlodLayer, usize),
    members: &[usize],
    builder: &Builder,
) -> usize {
    let actors = match recipe {
        Recipe::Voxel => return voxels::working_bytes(instances, members),
        Recipe::Shell => working_bytes(instances, (hlod, families), members),
        Recipe::Merge => merged_bytes(instances, (hlod, families, builder.library), members),
        Recipe::Simplified => simplified_bytes(instances, (hlod, families), members),
    };
    actors.saturating_add(super::fields::working_bytes(
        instances, hlod, members, builder,
    ))
}

/// What `world_dag` makes: the world DAG, its actors, each cell's rows, the cells whose actor could
/// not be made, and what the making measured.
type WorldBuild = (WorldDag, Vec<Actor>, ActorRows, Vec<Failure>, Measures);

/// The actors of `job` — its cell, recipe and original objects — made by layer `hlod`, first drawn
/// from its cell `node`'s distance (`HlodNode::seen_from`), whatever its level; a merged actor's
/// DAG holds the faces of that cell's box too (`HlodNode::cell`).
fn make_job(
    instances: &[Instance],
    (job, hlod, node): (&JobCell, &HlodLayer, &HlodNode),
    builder: &Builder,
) -> Result<Job> {
    let started = Instant::now();
    (builder.checkpoint)()?;
    let (cell, recipe, members) = (job.0, job.1, job.2.as_slice());
    let seen = node.seen_from;
    Ok(match recipe {
        Recipe::Voxel => {
            let library = (builder.library, builder.checkpoint);
            let settings = hlod.mesh_build.voxels;
            let made = voxels::voxel_actor(instances, (seen, cell), (members, settings), library)?;
            let mut spent = Spent::default();
            spent.ms[VOXEL] = crate::hlod::flatten::millis(started);
            Job {
                made: made.map(|actor| vec![actor]).map_err(Cow::Borrowed),
                spent,
            }
        }
        Recipe::Shell => approximated_actor(instances, (seen, cell), hlod, members, builder)?,
        Recipe::Merge => {
            merged_actors(instances, (seen, cell, &node.cell), hlod, members, builder)?
        }
        Recipe::Simplified => simplified_actor(instances, (seen, cell), hlod, members, builder)?,
    })
}

/// The world DAG of `instances` over the chain `tree` (`HlodNode`, leaves first), its actors, each
/// cell's rows and the cells whose actor could not be made: per cell whose actor a job layer builds
/// (`HlodNode::actor`), that layer's actors — HLOD 0 per main cell of a layer not
/// instanced, HLOD 1 per HLOD 0 cell, then each next level up to each chain's top —, each made of
/// the cell's original objects, a cell of a chain's last grid building none; its objects standing
/// as themselves — an instanced layer's every one — the rows of its actor, nothing built of them
/// (`instanced::actor_rows`). The jobs are `prepared`'s: each one the compile cache keeps is read
/// back, each other built and kept under its key (`store.rs`). The clusters of actor `k` wear what
/// it wears (`Wears`), and name `k`. In culling order, its pages written; with what the making
/// measured.
pub(crate) fn world_dag(
    instances: &[Instance],
    tree: &[HlodNode],
    builder: &Builder,
    prepared: Prepared,
) -> Result<WorldBuild> {
    let started = Instant::now();
    let cpu = crate::support::perf::rss::cpu_ms();
    let Prepared {
        plan: Plan { jobs, rows },
        keys,
        kept,
    } = prepared;
    let levels = tree
        .iter()
        .map(|node| node.actor_level + 1)
        .max()
        .unwrap_or(0);
    let rank = ranks(instances, &jobs);
    let tally = Tally::started((&jobs, tree), (builder, &rank), levels);
    // The jobs the cache keeps end first; the others are built.
    (0..jobs.len())
        .filter(|&job| kept[job].is_some())
        .for_each(|job| tally.told(job, Instant::now(), true));
    let kept_count = kept.iter().flatten().count();
    let (made, admitted) = built_or_kept(instances, (tree, &jobs, &keys), (builder, &tally), kept)?;
    let placed = |job: usize| (jobs[job].0, tree[jobs[job].0].actor_level);
    let (mut actors, failures, mut measures) = gathered(made, levels, &placed);
    measures.waited = admitted.waited;
    measures.most_bytes = admitted.most;
    (measures.built, measures.kept) = (jobs.len() - kept_count, kept_count);
    let wall = crate::shared_math::elapsed_ms(started);
    let spent = crate::support::perf::rss::cpu_ms()
        .zip(cpu)
        .map(|(now, then)| now - then);
    measures.parallelism = spent.map(|cpu| cpu / wall.max(1.0));
    measures.estimate_over_peak = (admitted.measured)
        .filter(|&measured| measured > 0.0)
        .map(|measured| 1.0 / measured);
    let world = spliced(&mut actors, (tree, builder.hlod))?;
    Ok((world, actors, rows, failures, measures))
}

/// Each job's rank on the critical path: its own work — no job reads another's, so no work waits
/// on it —, its objects' triangles, a shell's weighing more (`SHELL_WEIGHT`): the longest starts
/// first, and the last to end is never a long one started late.
fn ranks(instances: &[Instance], jobs: &[JobCell]) -> Vec<u64> {
    (jobs.iter())
        .map(|(_, recipe, members)| {
            let weight = match recipe {
                Recipe::Shell | Recipe::Simplified => SHELL_WEIGHT,
                Recipe::Merge | Recipe::Voxel => 1,
            };
            triangles(instances, members) as u64 * weight
        })
        .collect()
}

/// Every job of `jobs` in their order: each one the compile cache kept (`kept`) as it was read,
/// every other made of its cell's original objects alone — no job reads another's result —, as
/// many at once as the job's room admits, the longest first (`ranks`), kept under its key (`keys`)
/// once made — but one of a layer baking its materials wearing a graph the library left out
/// (`Library::left_out`), which a run on a device compiling it bakes: a layer keeping its
/// materials, or a voxel one, reads no graph, its cell the same whatever the device — and told to
/// `tally` as it ends; with what the admission ran under.
fn built_or_kept(
    instances: &[Instance],
    (tree, jobs, keys): (&[HlodNode], &[JobCell], &[Option<String>]),
    (builder, tally): (&Builder, &Tally),
    kept: Vec<Option<Job>>,
) -> Result<(Vec<Job>, Admitted)> {
    let layers = &builder.hlod.layers;
    let hlod_of = |job: usize| &layers[tree[jobs[job].0].actor.expect("a cell whose layer builds")];
    let families = builder.o.texture_formats.len();
    let todo: Vec<usize> = (0..jobs.len()).filter(|&j| kept[j].is_none()).collect();
    // Each job's bytes, from the original objects it reads alone.
    let estimate = |k: usize, _: &Done<Job>| {
        let job = todo[k];
        let recipe = (jobs[job].1, hlod_of(job), families);
        job_bytes(instances, recipe, &jobs[job].2, builder)
    };
    // A job: its cell's actors, whatever its level, first drawn at its cell's grid range
    // (`HlodNode::seen_from`), kept under its key once made.
    let make = |k: usize, _: &Done<Job>| -> Result<Job> {
        let (job, started) = (todo[k], Instant::now());
        let node = &tree[jobs[job].0];
        let made = make_job(instances, (&jobs[job], hlod_of(job), node), builder)?;
        let left_out = |&i: &usize| builder.library.left_out(instances[i].material);
        let keeps = !crate::hlod::flatten::bakes(hlod_of(job)) || !jobs[job].2.iter().any(left_out);
        if let (Some(store), Some(key), true) = (builder.cells, &keys[job], keeps) {
            store.put(key, &made);
        }
        tally.told(job, started, false);
        Ok(made)
    };
    let todo_rank: Vec<u64> = todo.iter().map(|&job| tally.rank[job]).collect();
    let room = (Room::Measured(builder.room), Some(todo_rank.as_slice()));
    let (built, admitted) = run_admitted(&alone(todo.len()), room, estimate, make)?;
    let mut built = built.into_iter();
    let made: Vec<Job> = (kept.into_iter())
        .map(|kept| kept.unwrap_or_else(|| built.next().expect("a job built")))
        .collect();
    Ok((made, admitted))
}

/// What the jobs tell as they end, each level's jobs from HLOD 0 and the work of all told once at
/// the start (`started`): the jobs ended, of all and of each level, and the work they held — each
/// job's `rank` —: a long cook shows where it stands.
struct Tally<'a> {
    jobs: &'a [JobCell],
    tree: &'a [HlodNode],
    builder: &'a Builder<'a>,
    rank: &'a [u64],
    work: u64,
    level_ended: Vec<AtomicUsize>,
    ended: AtomicUsize,
    worked: AtomicU64,
}

impl<'a> Tally<'a> {
    /// The tally of `jobs` over `tree`, `levels` of them from HLOD 0, each job's work its `rank`,
    /// told through `builder`'s progress: each level's jobs and the work of all are told first.
    fn started(
        (jobs, tree): (&'a [JobCell], &'a [HlodNode]),
        (builder, rank): (&'a Builder<'a>, &'a [u64]),
        levels: usize,
    ) -> Self {
        let mut level_jobs = vec![0usize; levels];
        (jobs.iter()).for_each(|(cell, ..)| level_jobs[tree[*cell].actor_level] += 1);
        let work = rank.iter().sum::<u64>();
        (builder.progress)(json!({"phase": "hlod", "completed": 0, "total": jobs.len(),
            "workCompleted": 0, "workTotal": work, "levelTotals": level_jobs}));
        Self {
            jobs,
            tree,
            builder,
            rank,
            work,
            level_ended: (0..levels).map(|_| AtomicUsize::new(0)).collect(),
            ended: AtomicUsize::new(0),
            worked: AtomicU64::new(0),
        }
    }

    /// Tells that job `job` ended — built, or kept by the cache (`kept`) —, started at `started`:
    /// its level, cell, builder and wall milliseconds, with the jobs ended, of all and of its
    /// level, and the work done.
    fn told(&self, job: usize, started: Instant, kept: bool) {
        let cell = self.jobs[job].0;
        let level = self.tree[cell].actor_level;
        let layer = self.tree[cell].actor.expect("a cell whose layer builds");
        let name = self.builder.hlod.layers[layer].builder.name();
        let level_completed = self.level_ended[level].fetch_add(1, Ordering::Relaxed) + 1;
        let completed = self.ended.fetch_add(1, Ordering::Relaxed) + 1;
        let rank = self.rank[job];
        let done = self.worked.fetch_add(rank, Ordering::Relaxed) + rank;
        (self.builder.progress)(
            json!({"phase": "hlod", "completed": completed, "total": self.jobs.len(),
            "workCompleted": done, "workTotal": self.work,
            "level": level, "levelCompleted": level_completed, "cell": cell, "builder": name,
            "kept": kept, "ms": crate::shared_math::elapsed_ms(started)}),
        );
    }
}

/// The world DAG of `actors`, each one's build moved in: in culling order, its pages written.
fn spliced(actors: &mut [Actor], (tree, hlod): (&[HlodNode], &Hlod)) -> Result<WorldDag> {
    // Every attribute an actor carries: a flattened actor its normals and atlas coordinates — an
    // approximated one its tangents too —, a merged one the texture sets of its sources
    // (`merge::sections`).
    let layout = (actors.iter())
        .flat_map(|actor| actor.built.2.iter().map(|a| a.flag))
        .fold(FLAG_NORMAL | FLAG_UV, |flags, flag| flags | flag);
    let mut world = WorldDag {
        carried: empty(layout),
        ..WorldDag::default()
    };
    for actor in actors.iter_mut() {
        let (dag, positions, carried, extents) = std::mem::take(&mut actor.built);
        // The world's attributes on the actor's vertices, zeros for one it lacks.
        let arrays = conform(carried, layout, positions.len() / 3);
        let arrays: Vec<&Attribute> = arrays.iter().collect();
        let voxels = std::mem::take(&mut actor.voxels);
        world.splice(dag, (&positions, &arrays), (voxels, actor.cell), extents);
    }
    // The pages first: their bytes are what the assignment weighs, whose fill order the clusters
    // take (`WorldDag::in_culling_order`).
    (world.pages, world.decoded) = encode_pages(&world)?;
    world.in_culling_order((tree, hlod))?;
    Ok(world)
}

/// How much heavier a shell's or a simplified job weighs per triangle on the critical path than a
/// merged or voxel one: either passes over its cell in each of its steps — field, march, close,
/// simplify, unwrap, bake — where a merge concatenates its sources once; all then build a DAG. A
/// coarse prior that only orders the jobs, never a measure.
const SHELL_WEIGHT: u64 = 4;
