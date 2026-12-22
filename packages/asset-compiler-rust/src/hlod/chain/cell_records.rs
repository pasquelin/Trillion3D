//! One HLOD cell's records (docs/FORMAT.md, World HLOD), the start of its head: everything its actor
//! needs to be packed and drawn, every bundle, cluster, group and node named by its rank inside the
//! cell, so that the head read alone decodes. A 64-byte header (magic, version, the cell's rank,
//! its counts — bundles, root bundles, clusters, groups, nodes, rows, objects, world actors —, its
//! pool's length, then the rank of its first bundle in the world, zeros to the end), then
//! 56-byte bundles, 188-byte clusters in the order their streaming pages are filled in, 64-byte
//! groups, 128-byte culling nodes, the first the cell's root, and the `u32` pool: the lists the
//! bundles and the groups name, then the node ranks of the objects the cell holds itself and the
//! ranks of their world actors. A record that names anything outside its cell is refused.
use super::merge::WorldDag;
use super::records::{index, invalid, page_facts, Records};
use super::*;
use crate::compiler::pages::bundles::{Bundle, Laid};
use std::ops::Range;
use trillion3d_page_codec::culling::{CullingNode, CULLING_STRIDE};

pub(crate) const CELL_MAGIC: &[u8; 4] = b"WRTC";
/// Bytes of a cell's header, a bundle, a cluster, a group and a culling node.
pub(crate) const CELL_STRIDES: [usize; 5] = [64, 56, 188, 64, CULLING_STRIDE * 8];

/// What of the world is one cell's: its runs of clusters and of bundles, how many of those lead as
/// root bundles, and its groups, in the world's order.
#[derive(Clone, Debug, Default)]
pub(super) struct Own {
    pub clusters: Range<usize>,
    pub bundles: Range<usize>,
    pub roots: usize,
    pub groups: Vec<usize>,
}

/// Each of the `cells` cells' part of `world`, laid as `laid`: its clusters and its bundles follow
/// each other, cell after cell, as the assignment files the covers.
pub(super) fn cut(world: &WorldDag, laid: &Laid, cells: usize) -> Result<Vec<Own>> {
    let mut owned = vec![Own::default(); cells];
    let (mut last, mut bundles) = (None, 0);
    for slot in 0..world.clusters.len() {
        let (cell, bundle) = (world.hlod(slot), laid.bundle_of[slot]);
        let own = &mut owned[cell];
        if last != Some(cell) {
            if last.is_some_and(|last| last > cell) || bundle != bundles {
                return Err(invalid(&format!(
                    "HLOD cell {cell} shares its clusters' run"
                )));
            }
            own.clusters.start = slot;
            own.bundles.start = bundle;
            last = Some(cell);
        }
        own.clusters.end = slot + 1;
        own.bundles.end = bundle + 1;
        bundles = bundle + 1;
    }
    for own in &mut owned {
        let root = &laid.root[own.bundles.clone()];
        own.roots = root.iter().take_while(|&&root| root).count();
        if root[own.roots..].contains(&true) {
            return Err(invalid("a root bundle after a finer one"));
        }
    }
    for (rank, group) in world.groups.iter().enumerate() {
        let child = group.children.first();
        let child = child.ok_or_else(|| invalid(&format!("group {rank} of no cluster")))?;
        owned[world.hlod(*child)].groups.push(rank);
    }
    Ok(owned)
}

/// `rank` counted inside `run`, or the refusal of `what`, which names it.
fn inside(rank: usize, run: &Range<usize>, what: &str) -> Result<usize> {
    if run.contains(&rank) {
        return Ok(rank - run.start);
    }
    Err(invalid(&format!("{what} names {rank}, outside its cell")))
}

/// `ranks` counted inside `run` (`inside`).
fn all_inside(ranks: &[usize], run: &Range<usize>, what: &str) -> Result<Vec<usize>> {
    ranks.iter().map(|&rank| inside(rank, run, what)).collect()
}

/// A cell's records being written: the world and how it is laid, the cell and its part of it, its
/// culling nodes, its rows' bytes, and the objects it holds with their world actors.
pub(super) struct CellRecords<'a> {
    pub world: &'a WorldDag,
    pub laid: &'a Laid,
    pub cell: usize,
    pub own: &'a Own,
    /// The world's rank of the cell's first bundle, the bundles counted cell after cell, a cell's
    /// rows last.
    pub first_bundle: usize,
    pub rows: &'a [u8],
    pub objects: (&'a [usize], &'a [usize]),
}

impl CellRecords<'_> {
    fn nodes(&self) -> &[CullingNode] {
        &self.world.culling[self.cell]
    }

    /// The bundles it holds: its pages', then its rows' if it places any.
    pub(super) fn bundles(&self) -> usize {
        self.own.bundles.len() + usize::from(!self.rows.is_empty())
    }

    /// The counts its header and its entry in the index state: bundles, root bundles, clusters,
    /// groups, nodes and rows.
    pub(super) fn counts(&self) -> [usize; 6] {
        [
            self.bundles(),
            self.own.roots,
            self.own.clusters.len(),
            self.own.groups.len(),
            self.nodes().len(),
            self.rows.len() / builds::ROW_BYTES,
        ]
    }

    /// The bytes its records take.
    pub(super) fn bytes(&self) -> usize {
        let listed = |rank: &usize| {
            let group = &self.world.groups[*rank];
            group.children.len() + group.outputs.len()
        };
        let needed = self.laid.bundles[self.own.bundles.clone()].iter();
        let pool = needed.map(|b| b.dependencies.len()).sum::<usize>()
            + self.own.groups.iter().map(listed).sum::<usize>()
            + self.objects.0.len()
            + self.objects.1.len();
        let [header, bundle, cluster, group, node] = CELL_STRIDES;
        header
            + bundle * self.bundles()
            + cluster * self.own.clusters.len()
            + group * self.own.groups.len()
            + node * self.nodes().len()
            + 4 * pool
    }

    /// Its records' bytes, refused where they would break what a reader holds them to.
    pub(super) fn encode(&self) -> Result<Vec<u8>> {
        let leaves = self.leaves();
        refusals::check_nodes(self.cell, self.nodes(), &leaves)?;
        let mut r = Records::default();
        r.out.reserve(self.bytes());
        r.out.raw(CELL_MAGIC);
        r.word(WORLD_ROOTS_VERSION);
        r.word(index(self.cell)?);
        for count in self.counts() {
            r.word(index(count)?);
        }
        r.word(index(self.objects.0.len())?);
        r.word(index(self.objects.1.len())?);
        let pool_words = r.out.bytes.len();
        r.word(0); // the pool's length, known once every list is in it
        r.word(index(self.first_bundle)?);
        while r.out.bytes.len() < CELL_STRIDES[0] {
            r.word(0);
        }
        self.bundle_records(&mut r)?;
        for (slot, drawn) in self.own.clusters.clone().zip(&leaves) {
            self.cluster_record(&mut r, slot, drawn)?;
        }
        for &rank in &self.own.groups {
            self.group_record(&mut r, rank)?;
        }
        // Written as they are: a ceiling of -1 marks a subtree holding a root.
        for node in self.nodes() {
            node.flat().into_iter().for_each(|value| r.out.f64(value));
        }
        for &rank in self.objects.0.iter().chain(self.objects.1) {
            r.pool.push(index(rank)?);
        }
        let bytes = r.end(pool_words);
        if bytes.len() != self.bytes() {
            return Err(invalid("a cell's records of another length"));
        }
        Ok(bytes)
    }

    /// Its bundles: where each starts from the head's first byte as two words, its length, how many
    /// pages it holds, the bundles it needs and its digest. The rows lie after the records, then the
    /// root bundles, which end the head, then the finer ones; the rows' record is the last.
    fn bundle_records(&self, r: &mut Records) -> Result<()> {
        let pages = &self.laid.bundles[self.own.bundles.clone()];
        let first = pages.first().map_or(0, |bundle| bundle.start);
        let start = self.bytes() + self.rows.len();
        let mut record = |at: usize, bundle: &Bundle, needed: &[usize]| {
            r.word(at as u32);
            r.word((at as u64 >> 32) as u32);
            r.word(index(bundle.bytes)?);
            r.word(index(bundle.count)?);
            r.pooled(needed.iter())?;
            r.out.raw(&bundle.sha256);
            Ok(())
        };
        for bundle in pages {
            let needed = all_inside(&bundle.dependencies, &self.own.bundles, "a bundle")?;
            record(start + bundle.start - first, bundle, &needed)?;
        }
        if self.rows.is_empty() {
            return Ok(());
        }
        let rows = Bundle {
            start: 0,
            bytes: self.rows.len(),
            count: 0,
            dependencies: Vec::new(),
            sha256: digest_bytes(self.rows),
            band: None,
        };
        record(self.bytes(), &rows, &[])
    }

    /// World cluster `slot`: its level, its triangles, the rank of the actor whose flattened
    /// material it wears — the world's —, its bundle and its offset there, three zeros, then as
    /// `f64` its error, its parent's (NaN for a root), its sphere, its parent's (NaN for a root),
    /// the minimum and the maximum of what it draws (`drawn`), then its page's facts (`page_facts`).
    fn cluster_record(
        &self,
        r: &mut Records,
        slot: usize,
        drawn: &refusals::Bounded,
    ) -> Result<()> {
        let (world, laid) = (self.world, self.laid);
        let cluster = &world.clusters[slot];
        let root = cluster.is_root();
        let (bundle, offset) = laid.at[slot];
        r.word(index(cluster.level)?);
        r.word(index(world.pages[slot].triangles)?);
        r.word(index(world.actors[slot])?);
        r.word(index(inside(bundle, &self.own.bundles, "a cluster")?)?);
        r.word(index(offset)?);
        for _ in 0..3 {
            r.word(0);
        }
        r.float(cluster.lod_error);
        r.float(cluster.parent_error);
        r.floats(Some(&cluster.sphere));
        r.floats((!root).then_some(&cluster.parent_sphere));
        r.floats(Some(&drawn.min));
        r.floats(Some(&drawn.max));
        page_facts(
            r,
            &world.pages[slot],
            (laid.lengths[slot], laid.resident[slot]),
        )
    }

    /// World group `rank`: its level, its children and its outputs in the pool, a zero, then as
    /// `f64` its error and its sphere.
    fn group_record(&self, r: &mut Records, rank: usize) -> Result<()> {
        let group = &self.world.groups[rank];
        let own = &self.own.clusters;
        let children = all_inside(&group.children, own, "a group")?;
        let outputs = all_inside(&group.outputs, own, "a group")?;
        let members = group.children.iter().chain(&group.outputs);
        if let Some(over) = members.max_by(|a, b| self.error_of(**a).total_cmp(&self.error_of(**b)))
        {
            refusals::check_group(rank, group.error, self.error_of(*over))?;
        }
        r.word(index(group.level)?);
        r.pooled(children.iter())?;
        r.pooled(outputs.iter())?;
        r.word(0);
        r.float(group.error);
        r.floats(Some(&group.sphere));
        Ok(())
    }

    fn error_of(&self, slot: usize) -> f64 {
        self.world.clusters[slot].lod_error
    }

    /// What its culling leaves hold: each of its clusters' box, replacement ball and errors.
    fn leaves(&self) -> Vec<refusals::Bounded> {
        (self.world.clusters[self.own.clusters.clone()].iter())
            .map(|cluster| {
                let (min, max) = cluster.drawn_box(&self.world.decoded);
                refusals::Bounded {
                    min,
                    max,
                    sphere: cluster.parent_sphere,
                    min_error: cluster.lod_error,
                    parent_error: cluster.parent_error,
                }
            })
            .collect()
    }
}
