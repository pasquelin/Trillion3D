//! The world's jobs before any is made (`Plan`): per cell whose actor a layer builds
//! (`HlodNode::actor`), its objects standing as themselves — its rows — and the job making the
//! others into its actors; and what the compile cache holds of them (`Prepared`): each job's key
//! and, where the cache keeps it, the job read back (`store.rs`), which nothing builds again.
use super::instanced::{actor_rows, split, ActorRows};
use super::keys::{job_keys, JobCell};
use super::store::CellStore;
use super::*;
use crate::compiler::tables::partition::HlodNode;
use crate::hlod::flatten::Recipe;

/// The world's jobs, in cell order, and each cell's rows.
pub(crate) struct Plan {
    pub(super) jobs: Vec<JobCell>,
    pub(super) rows: ActorRows,
}

/// The jobs of `instances` over the chain `tree` of `hlod`'s layers: each cell's members — its
/// original objects, every instance under it through every level between — at every level at
/// once, each list in the instances' order: the chain lists each level's cells after the level
/// below's, so the cells' order is the layers'. The objects standing as themselves in a cell's
/// actor are its rows, nothing built of them; the others its job's, when its layer builds a mesh
/// (`Recipe::of`).
fn plan(instances: &[Instance], tree: &[HlodNode], hlod: &Hlod) -> Plan {
    let built_by = |cell: usize| tree[cell].actor.map(|p| &hlod.layers[p]);
    let mut members: BTreeMap<usize, Vec<usize>> = BTreeMap::new();
    for (i, instance) in instances.iter().enumerate() {
        if instance.cover.indices.is_empty() {
            continue;
        }
        let mut cell = Some(instance.hlod);
        while let Some(at) = cell {
            if built_by(at).is_some() {
                members.entry(at).or_default().push(i);
            }
            cell = tree[at].parent;
        }
    }
    let mut rows: ActorRows = vec![Vec::new(); tree.len()];
    let mut jobs: Vec<JobCell> = Vec::new();
    for (cell, objects) in members {
        let layer = built_by(cell).expect("a cell whose layer builds actors");
        let builds = layer.builder;
        let (built, standing) = split(instances, &objects, builds);
        let stands_on_fallback = builds == HlodBuilder::Instanced && !layer.cluster_dag;
        rows[cell] = actor_rows(instances, &standing, stands_on_fallback);
        if let Some(recipe) = Recipe::of(builds).filter(|_| !built.is_empty()) {
            jobs.push((cell, recipe, built));
        }
    }
    Plan { jobs, rows }
}

/// The world's jobs with what the cache holds of them: each job's key — none without a cache
/// (`CellStore`) — and each job the cache kept, read back.
pub(crate) struct Prepared {
    pub(super) plan: Plan,
    pub(super) keys: Vec<Option<String>>,
    pub(super) kept: Vec<Option<Job>>,
}

impl Prepared {
    /// The jobs of `instances` over `tree` (`plan`), each looked up in `store` under its key
    /// (`keys::job_keys`), side by side on the caller's pool.
    pub(crate) fn of(
        instances: &[Instance],
        tree: &[HlodNode],
        hlod: &Hlod,
        store: Option<&CellStore>,
    ) -> Self {
        let plan = plan(instances, tree, hlod);
        let count = plan.jobs.len();
        let Some(store) = store else {
            return Self {
                plan,
                keys: vec![None; count],
                kept: (0..count).map(|_| None).collect(),
            };
        };
        let keys = job_keys(instances, tree, (&plan.jobs, &hlod.layers), store);
        let kept = (keys.par_iter().zip(&plan.jobs))
            .map(|(key, &(cell, ..))| store.get(key, cell))
            .collect();
        Self {
            plan,
            keys: keys.into_iter().map(Some).collect(),
            kept,
        }
    }

    /// Whether a job is left to build: one the cache does not keep.
    pub(crate) fn builds_any(&self) -> bool {
        self.kept.iter().any(Option::is_none)
    }

    /// Every job's key, in the jobs' order; none without a cache.
    pub(crate) fn keys(&self) -> Vec<String> {
        self.keys.iter().flatten().cloned().collect()
    }
}
