//! The index of the world's HLOD cells and `world-roots.table` over it (docs/FORMAT.md, World HLOD):
//! what a load reads before any cell. Each cell has one 192-byte entry — its place in the chain,
//! its counts, where its head lies, its bounds, its digest —, the entries lie in pages of one stream
//! unit at most, under index pages of `FAN_OUT` slots, in `world-roots.bin` after the heads, each
//! page after those it lists. The table holds the top slots alone: its size does not grow with the
//! world.
//!
//! The pages are cut by where their cells are needed (`cell_entry.rs`, `Reach`): by range first, then in two at the median of the cells' centres on
//! the axis of least cost (`split::bisect_least_cost`, every tree's split): a page of near cells is
//! never read for one that reaches far. A cell's page is asked for wherever a page of the cells under
//! it is.
use super::cell_entry::{wide, Entry, Reach};
use super::records::{index, invalid, Records, TABLE_MAGIC};
use super::*;
use crate::compiler::tables::partition::pages::FAN_OUT;
use crate::compiler::tables::partition::HlodNode;
use trillion3d_math::geometry::aabb::centre;
use trillion3d_page_codec::split::bisect_least_cost;

const INDEX_MAGIC: &[u8; 4] = b"WRTI";
const ACTORS_MAGIC: &[u8; 4] = b"WRTA";
/// Bytes of the table's header, before its slots; of an index page's or the world actors' header; of
/// a slot; of a cell's entry; of a world actor.
pub(crate) const INDEX_STRIDES: [usize; 5] = [120, 16, 112, 192, 16];
/// A slot's kind: an index page of slots, or a page of cells; zero, no page.
const KIND_INDEX: u32 = 1;
const KIND_CELLS: u32 = 2;

/// A page of the index as the page over it names it: its range in the binary, its kind, where the
/// cells under it are needed, how many they are, and its digest.
pub(super) struct Slot {
    offset: usize,
    bytes: usize,
    kind: u32,
    pub reach: Reach,
    pub cells: usize,
    sha256: [u8; 32],
}

impl Slot {
    fn record(&self, r: &mut Records) -> Result<()> {
        wide(r, self.offset);
        r.word(index(self.bytes)?);
        r.word(self.kind);
        // Written as they are: a range without end is everywhere.
        r.out.f64(self.reach.range);
        self.reach.bounds.iter().for_each(|&value| r.out.f64(value));
        r.out.raw(&self.sha256);
        r.word(index(self.cells)?);
        r.word(0);
        Ok(())
    }
}

/// Where the page of each cell of `tree` is asked for: where the cell is (`Entry::reach`), and wherever
/// the page of a cell under it is, whatever grid reaches farther: no cell's page is ever open without
/// those of the cells over it. A cell's rank is below its parent's: one pass.
fn reaches(tree: &[HlodNode], entries: &[Entry]) -> Vec<Reach> {
    let mut reach: Vec<Reach> = entries.iter().map(|entry| entry.reach(tree)).collect();
    for id in 0..tree.len() {
        if let Some(parent) = tree[id].parent {
            reach[parent] = reach[parent].with(&reach[id]);
        }
    }
    reach
}

/// The index being written after the heads of `bin`: the chain, its cells' entries, where each is
/// needed, and how many entries a page holds.
pub(super) struct Pager<'a> {
    pub bin: &'a mut Vec<u8>,
    tree: &'a [HlodNode],
    entries: &'a [Entry],
    reach: Vec<Reach>,
    centres: Vec<[f64; 3]>,
    capacity: usize,
}

impl<'a> Pager<'a> {
    /// The pager of `entries`, one per cell of `tree` in its order, each page `page_bytes` at most.
    pub(super) fn new(
        bin: &'a mut Vec<u8>,
        (tree, entries): (&'a [HlodNode], &'a [Entry]),
        page_bytes: usize,
    ) -> Self {
        Self {
            bin,
            tree,
            entries,
            reach: reaches(tree, entries),
            centres: (tree.iter())
                .map(|HlodNode { content: b, .. }| centre([b[0], b[1], b[2]], [b[3], b[4], b[5]]))
                .collect(),
            capacity: (page_bytes - INDEX_STRIDES[1]) / INDEX_STRIDES[3],
        }
    }

    /// Cuts `ids` in two: between two ranges, at the change nearest its middle, while its cells have
    /// several; at the median of their centres otherwise. Returns where.
    fn halve(&self, ids: &mut [usize]) -> usize {
        ids.sort_unstable_by(|&a, &b| {
            (self.reach[a].range.total_cmp(&self.reach[b].range)).then(a.cmp(&b))
        });
        let middle = ids.len() / 2;
        let changes = |at: &usize| self.reach[ids[at - 1]].range < self.reach[ids[*at]].range;
        if let Some(at) = (1..ids.len())
            .filter(changes)
            .min_by_key(|at| at.abs_diff(middle))
        {
            return at;
        }
        let corners = |id: usize| {
            let b = &self.tree[id].content;
            ([b[0], b[1], b[2]], [b[3], b[4], b[5]])
        };
        bisect_least_cost(ids, &self.centres, corners, middle);
        middle
    }

    /// The slots of the pages that list the cells `ids`, each written: the part of most cells halved
    /// first, until `FAN_OUT` parts or each fits one page.
    pub(super) fn slots(&mut self, ids: &mut [usize]) -> Result<Vec<Slot>> {
        let mut parts = vec![ids];
        while parts.len() < FAN_OUT {
            let over = (0..parts.len()).filter(|&at| parts[at].len() > self.capacity);
            let Some(at) = over.max_by_key(|&at| (parts[at].len(), usize::MAX - at)) else {
                break;
            };
            let part = parts.remove(at);
            let cut = self.halve(part);
            let (low, high) = part.split_at_mut(cut);
            parts.insert(at, high);
            parts.insert(at, low);
        }
        parts.into_iter().map(|part| self.page(part)).collect()
    }

    /// Writes the page that lists the cells `ids`: their entries, by rank, or the slots of the pages
    /// under it.
    fn page(&mut self, ids: &mut [usize]) -> Result<Slot> {
        ids.sort_unstable();
        let mut r = Records::default();
        let mut under: Vec<Reach> = ids.iter().map(|&id| self.reach[id]).collect();
        let header = |r: &mut Records, kind: u32, count: usize| {
            r.out.raw(INDEX_MAGIC);
            r.word(WORLD_ROOTS_VERSION);
            r.word(kind);
            r.word(count as u32);
        };
        let kind = if ids.len() <= self.capacity {
            header(&mut r, KIND_CELLS, ids.len());
            for &id in ids.iter() {
                self.entries[id].record(&mut r, &self.tree[id])?;
            }
            KIND_CELLS
        } else {
            let slots = self.slots(ids)?;
            under = slots.iter().map(|slot| slot.reach).collect();
            header(&mut r, KIND_INDEX, slots.len());
            slots.iter().try_for_each(|slot| slot.record(&mut r))?;
            KIND_INDEX
        };
        let first = under[0];
        let reach = under.iter().fold(first, |all, one| all.with(one));
        (under.iter()).try_for_each(|one| refusals::check_reach(&reach, one))?;
        let bytes = r.out.bytes;
        let offset = self.bin.len();
        self.bin.extend_from_slice(&bytes);
        Ok(Slot {
            offset,
            bytes: bytes.len(),
            kind,
            reach,
            cells: ids.len(),
            sha256: digest_bytes(&bytes),
        })
    }
}

/// The world actors' section: a 16-byte header (magic, version, their count, the pool's length),
/// then for each its id's UTF-8 in the pool and the HLOD 0 cells that hold an object it poured, then
/// the pool.
fn actors_section(objects: &ChainObjects) -> Result<Vec<u8>> {
    let mut cells = vec![Vec::new(); objects.ids.len()];
    for (cell, actors) in objects.actors.iter().enumerate() {
        for &actor in actors {
            let of: &mut Vec<usize> = (cells.get_mut(actor))
                .ok_or_else(|| invalid(&format!("HLOD cell {cell} of world actor {actor}")))?;
            of.push(cell);
        }
    }
    let mut r = Records::default();
    r.out.raw(ACTORS_MAGIC);
    r.word(WORLD_ROOTS_VERSION);
    r.word(index(objects.ids.len())?);
    r.word(0); // the pool's length, known once every list is in it
    for (id, cells) in objects.ids.iter().zip(&cells) {
        r.text(id)?;
        r.pooled(cells.iter())?;
    }
    Ok(r.end(12))
}

/// Appends the world actors' section and the index of `entries` after the heads of `bin`, and
/// returns `world-roots.table` over it: magic, version, the counts — cells, world actors, clusters,
/// slots —, the binary's length as two words and its digest, the world actors' section — its offset
/// as two words, its length, a zero, its digest —, the most clusters and the most culling nodes one
/// cell holds, then `FAN_OUT` 112-byte slots, zeros past the last. The binary's fingerprint comes
/// with it.
pub(super) fn with_index(
    bin: &mut Vec<u8>,
    (tree, entries): (&[HlodNode], &[Entry]),
    objects: &ChainObjects,
) -> Result<(Vec<u8>, String)> {
    let actors = actors_section(objects)?;
    let actors_at = bin.len();
    bin.extend_from_slice(&actors);
    let mut ids: Vec<usize> = (0..entries.len()).collect();
    let slots = Pager::new(bin, (tree, entries), STREAM_BUNDLE_BYTES).slots(&mut ids)?;
    let mut r = Records::default();
    r.out.raw(TABLE_MAGIC);
    r.word(WORLD_ROOTS_VERSION);
    let clusters = entries.iter().map(|entry| entry.counts[2]).sum();
    for count in [entries.len(), objects.ids.len(), clusters, slots.len()] {
        r.word(index(count)?);
    }
    wide(&mut r, bin.len());
    let payload = digest_bytes(bin);
    r.out.raw(&payload);
    wide(&mut r, actors_at);
    r.word(index(actors.len())?);
    r.word(0);
    r.out.raw(&digest_bytes(&actors));
    for count in [2, 4] {
        let largest = entries.iter().map(|entry| entry.counts[count]).max();
        r.word(index(largest.unwrap_or(0))?);
    }
    slots.iter().try_for_each(|slot| slot.record(&mut r))?;
    r.out
        .bytes
        .resize(INDEX_STRIDES[0] + FAN_OUT * INDEX_STRIDES[2], 0);
    Ok((r.out.bytes, crate::hex_of(payload)))
}
