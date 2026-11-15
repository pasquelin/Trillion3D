//! The key of each cell's job: the fingerprint of everything its actors are made of, as Unreal's
//! World Partition HLOD builder hashes an HLOD actor's inputs (`UHLODRebuildPolicyHashCompare`:
//! a base key, its source actors and layer, its first drawn distance, each component's own hash).
//! Two jobs of one key make the same bytes; a job whose key a cache holds is read, never built.
//!
//! A cell's content (`content`) is what lies under it, built from its children's contents up:
//! - each object of its own — an HLOD 0 cell's —, in the cell's order: its source cover's
//!   fingerprint (`SourceCover::fingerprint`), its world matrix, its material — its rank and what
//!   the bakes read of it (`Sources::materials`) —, whether it stands as itself, its track and
//!   fallback, and its resolved assignment (`Assigned`);
//! - each object under a child cell, in the cell's order: the rank of that child among the cell's
//!   — the object itself is in the child's content —;
//! - for every object, the rank of its node, its mesh and its source among the cell's: the order
//!   and the sharing the builds read (`placements`, `merge::merged`), never a rank of the scene's,
//!   so an object added elsewhere leaves the cell's key as it was;
//! - then each child's content, in the chain's order.
//!
//! A job's key (`job_key`) is its cell's content with the format the jobs are made in
//! (`Format`), the job's settings every cell is built under (`Sources::world`), its layer's
//! resolved options — its builder, sizing, maps, grid and the rest —, its recipe, its level, the
//! distance it is first drawn from and its cell's box on its grid (`HlodNode::cell`), whose faces a
//! merged actor's DAG holds. A moved object changes its cell's content and every content above, so
//! its cell's job and every job above it are built again, and no other; a layer's options change
//! its own jobs' keys alone. The RAM allowance and the threads enter
//! nothing: what a job makes never depends on them.
use super::super::Instance;
use super::store::CellStore;
use crate::compiler::tables::partition::HlodNode;
use crate::hlod::flatten::Recipe;
use crate::support::digest::Fingerprint;
use crate::HlodLayer;
use rayon::prelude::*;
use std::collections::BTreeMap;

mod sources;
pub(crate) use sources::Sources;

/// A job: its cell, its recipe and the objects it reads.
pub(super) type JobCell = (usize, Recipe, Vec<usize>);

/// What every content reads: the instances, the chain's cells' objects (`held`), children and
/// each cell's rank among its parent's children, each source cover's fingerprint by its address,
/// and the store's material fingerprints.
struct Tree<'a, 'b> {
    instances: &'a [Instance<'b>],
    held: Vec<Vec<(usize, Option<usize>)>>,
    children: Vec<Vec<usize>>,
    birth: Vec<usize>,
    covers: BTreeMap<usize, [u8; 32]>,
    store: &'a CellStore<'a>,
}

/// The rank of each of `values` among the distinct ones, in their order.
fn ranks<T: Ord + Copy>(values: impl Iterator<Item = T> + Clone) -> impl Iterator<Item = u32> {
    let mut sorted: Vec<T> = values.clone().collect();
    sorted.sort_unstable();
    sorted.dedup();
    values.map(move |v| sorted.binary_search(&v).map_or(u32::MAX, |r| r as u32))
}

impl Tree<'_, '_> {
    /// Each cell's objects in the instances' order — every object with a triangle under it —,
    /// each with the child of the cell it lies under, none for an object of the cell's own.
    fn held(instances: &[Instance], tree: &[HlodNode]) -> Vec<Vec<(usize, Option<usize>)>> {
        let mut held = vec![Vec::new(); tree.len()];
        for (i, instance) in instances.iter().enumerate() {
            if instance.cover.indices.is_empty() {
                continue;
            }
            let (mut cell, mut below) = (Some(instance.hlod), None);
            while let Some(at) = cell {
                held[at].push((i, below));
                (below, cell) = (Some(at), tree[at].parent);
            }
        }
        held
    }

    /// The fingerprint of an object of `cell`'s own, `i`, its material as a cell of a layer
    /// baking its materials reads it where `bakes`, else as one keeping them does
    /// (`Sources::material`).
    fn own(&self, i: usize, print: &mut Fingerprint, bakes: bool) {
        let instance = &self.instances[i];
        print.bytes(&self.covers[&instance.source()]);
        instance.matrix.iter().for_each(|&v| {
            print.f64(v);
        });
        print.option(instance.material);
        let material = self.store.sources.material(&instance.material, bakes);
        print.bytes(material.map_or(&[][..], |m| &m[..]));
        print.flag(instance.instanced);
        print
            .option(instance.track.map(|t| t as u64))
            .option(instance.fallback);
        let assigned = self.store.assignments.get(instance.node).copied();
        let assigned = assigned.unwrap_or_default();
        print.option(assigned.layer.map(|l| l as u64));
        print.option(assigned.overruled.map(|l| l as u64));
        print.flag(assigned.instanced);
    }

    /// The content of `cell`, its children's in `contents` already (`content`), each object's
    /// material read as `own` reads it where `bakes`.
    fn content(&self, cell: usize, contents: &[Option<[u8; 32]>], bakes: bool) -> [u8; 32] {
        let held = &self.held[cell];
        let of = |i: usize| &self.instances[held[i].0];
        let all = 0..held.len();
        let nodes = ranks(all.clone().map(|k| of(k).node));
        let meshes = ranks(all.clone().map(|k| of(k).mesh));
        let sources = ranks(all.clone().map(|k| of(k).source()));
        let mut print = Fingerprint::default();
        print.size(held.len());
        for (((&(i, below), node), mesh), source) in held.iter().zip(nodes).zip(meshes).zip(sources)
        {
            match below {
                None => self.own(i, print.flag(false), bakes),
                Some(child) => {
                    print.flag(true).size(self.birth[child]);
                }
            }
            print
                .u64(u64::from(node) | u64::from(mesh) << 32)
                .u64(u64::from(source));
        }
        print.size(self.children[cell].len());
        for &child in &self.children[cell] {
            print.bytes(&contents[child].expect("a child's content before its parent's"));
        }
        print.finish()
    }
}

/// Each cell's height in the chain: 0 for a cell with no child, else one more than its highest
/// child's.
fn heights(children: &[Vec<usize>]) -> Vec<usize> {
    fn of(cell: usize, children: &[Vec<usize>], memo: &mut [Option<usize>]) -> usize {
        if let Some(height) = memo[cell] {
            return height;
        }
        let below = children[cell]
            .iter()
            .map(|&c| of(c, children, memo) + 1)
            .max();
        let height = below.unwrap_or(0);
        memo[cell] = Some(height);
        height
    }
    let mut memo = vec![None; children.len()];
    (0..children.len())
        .map(|cell| of(cell, children, &mut memo))
        .collect()
}

/// What every content of `tree` over `instances` reads (`Tree`).
fn tree_of<'a, 'b>(
    instances: &'a [Instance<'b>],
    tree: &[HlodNode],
    store: &'a CellStore<'a>,
) -> Tree<'a, 'b> {
    let (mut children, mut birth) = (vec![Vec::new(); tree.len()], vec![0; tree.len()]);
    for (cell, node) in tree.iter().enumerate() {
        if let Some(parent) = node.parent {
            birth[cell] = children[parent].len();
            children[parent].push(cell);
        }
    }
    let mut covers: BTreeMap<usize, &crate::hlod::chain::SourceCover> = BTreeMap::new();
    for instance in instances {
        covers.entry(instance.source()).or_insert(instance.cover);
    }
    let covers = (covers.into_par_iter())
        .map(|(address, cover)| (address, cover.fingerprint()))
        .collect();
    let held = Tree::held(instances, tree);
    Tree {
        instances,
        held,
        children,
        birth,
        covers,
        store,
    }
}

/// The content of every cell of `tree_of`, each object's material read as a cell of a layer baking
/// its materials reads it where `bakes` (`Tree::own`), each height's cells side by side once the
/// heights below are done.
fn contents(tree_of: &Tree, bakes: bool) -> Vec<[u8; 32]> {
    let count = tree_of.held.len();
    let heights = heights(&tree_of.children);
    let mut contents: Vec<Option<[u8; 32]>> = vec![None; count];
    for height in 0..=heights.iter().copied().max().unwrap_or(0) {
        let cells: Vec<usize> = (0..count).filter(|&c| heights[c] == height).collect();
        let done: Vec<[u8; 32]> = (cells.par_iter())
            .map(|&cell| tree_of.content(cell, &contents, bakes))
            .collect();
        for (cell, content) in cells.into_iter().zip(done) {
            contents[cell] = Some(content);
        }
    }
    contents
        .into_iter()
        .map(|c| c.expect("every cell's content"))
        .collect()
}

/// The key of the job making cell `cell`'s actors by `recipe` of layer `layer`, its content
/// `content`.
fn job_key(
    (cell, recipe, layer): (&HlodNode, Recipe, &HlodLayer),
    content: &[u8; 32],
    store: &CellStore,
) -> String {
    let format = store.format;
    let mut print = Fingerprint::default();
    print
        .u64(u64::from(format.version))
        .u64(u64::from(format.roots));
    print.text(format.compiler).bytes(&store.sources.world);
    print.text(&format!("{recipe:?} {layer:?}"));
    print.size(cell.actor_level).f64(cell.seen_from);
    for &at in &cell.cell {
        print.f64(at);
    }
    print.bytes(content);
    crate::hex_of(print.finish())
}

/// The key of each job of `jobs`, in their order, over the chain `tree` of `instances` whose
/// layers are `layers` (`job_key`): a job of a layer baking its materials keys the contents that
/// read the graphs drawing them, any other those that read none — a graph edited builds no cell of
/// a layer keeping its materials again.
pub(super) fn job_keys(
    instances: &[Instance],
    tree: &[HlodNode],
    (jobs, layers): (&[JobCell], &[HlodLayer]),
    store: &CellStore,
) -> Vec<String> {
    let tree_of = tree_of(instances, tree, store);
    let baked = contents(&tree_of, true);
    let kept = store
        .sources
        .reads_graphs()
        .then(|| contents(&tree_of, false));
    (jobs.iter())
        .map(|&(cell, recipe, _)| {
            let layer = &layers[tree[cell].actor.expect("a cell whose layer builds actors")];
            let contents = match &kept {
                Some(kept) if !crate::hlod::flatten::bakes(layer) => kept,
                _ => &baked,
            };
            job_key((&tree[cell], recipe, layer), &contents[cell], store)
        })
        .collect()
}
