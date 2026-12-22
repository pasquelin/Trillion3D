//! One HLOD cell as the world's index states it (`cell_index.rs`): its 192-byte entry — its place in
//! the chain, its counts, where its head lies, its bounds, its digest —, and where that entry is
//! needed: wherever its actor may be drawn, within its own grid's range, and, its actor standing in
//! its place past it, within its parent's (`Reach`); everywhere for an actor always loaded.
use super::cell_records::CellRecords;
use super::records::{index, invalid, nullable, Records};
use super::*;
use crate::compiler::pages::bundles::Bundle;
use crate::compiler::tables::partition::{grow_flat, Box6, HlodNode};

/// Where something of the chain is needed: within `range` metres of `bounds`.
#[derive(Clone, Copy, Debug)]
pub(super) struct Reach {
    pub range: f64,
    pub bounds: Box6,
}

impl Reach {
    /// The reach that holds both.
    pub(super) fn with(mut self, other: &Reach) -> Self {
        grow_flat(&mut self.bounds, &other.bounds);
        self.range = self.range.max(other.range);
        self
    }
}

/// One cell's entry: its rank, its counts (`CellRecords::counts`), where its head starts in the
/// binary, the bytes of its records, of its head and of its head with its finer bundles, its head's
/// digest, and how many cells whose actor stands lie in it.
#[derive(Clone, Debug)]
pub(super) struct Entry {
    pub cell: usize,
    pub counts: [usize; 6],
    pub offset: usize,
    pub records: usize,
    pub head: usize,
    pub bytes: usize,
    pub sha256: [u8; 32],
    pub children: usize,
}

impl Entry {
    /// Whether its actor stands: it holds clusters or places rows.
    fn stands(&self) -> bool {
        self.counts[0] > 0
    }

    /// Where it is needed (the module's own words).
    pub(super) fn reach(&self, tree: &[HlodNode]) -> Reach {
        let of = |node: &HlodNode| Reach {
            range: node.seen_from,
            bounds: node.shown,
        };
        let mut own = of(&tree[self.cell]);
        match tree[self.cell].parent {
            _ if !self.stands() => own,
            Some(parent) => own.with(&of(&tree[parent])),
            None => {
                own.range = f64::INFINITY;
                own
            }
        }
    }

    /// Its record: its cell's rank and the cell its actor lies in (`u32::MAX`: an actor always
    /// loaded, or a cell nothing is built of); its level in the low 8 bits — 0 for an HLOD 0 cell,
    /// whose placements it draws, 1 at least for a cell of actors (`HlodNode::level`) —, `1` in the
    /// next bit when its actor asks a warm-up (`HlodNode::warmup`), the level of its cell on its grid
    /// in the next 7 (`HlodNode::rung`), its grid — the partition root's — in the high 16; its
    /// actor's HLOD level; its counts — clusters, groups, nodes, root bundles, bundles, rows —; its
    /// head's offset as two words, the bytes of its records and of its head; as `f64` the bounds it
    /// streams by and the union of what it holds; its head's digest; how many cells whose actor
    /// stands lie in it, and a zero.
    pub(super) fn record(&self, r: &mut Records, node: &HlodNode) -> Result<()> {
        let (level, grid, rung) = (index(node.level)?, index(node.grid)?, node.rung);
        if level > 0xff || rung > 0x7f || grid > 0xffff {
            return Err(invalid(&format!(
                "HLOD level {level} past 8 bits, cell level {rung} past 7 or grid {grid} past 16"
            )));
        }
        r.word(index(self.cell)?);
        r.word(nullable(node.parent)?);
        r.word(level | u32::from(node.warmup) << 8 | rung << 9 | grid << 16);
        r.word(index(node.actor_level)?);
        let [bundles, roots, clusters, groups, nodes, rows] = self.counts;
        for count in [clusters, groups, nodes, roots, bundles, rows] {
            r.word(index(count)?);
        }
        wide(r, self.offset);
        r.word(index(self.records)?);
        r.word(index(self.head)?);
        r.floats(Some(&node.shown));
        r.floats(Some(&node.content));
        r.out.raw(&self.sha256);
        r.word(index(self.children)?);
        r.word(0);
        Ok(())
    }
}

/// `value` as two words, the low one first.
pub(super) fn wide(r: &mut Records, value: usize) {
    r.word(value as u32);
    r.word((value as u64 >> 32) as u32);
}

/// States in each of `entries` how many cells of the chain `tree` whose actor stands lie in it: a
/// reader shows a cell in place of its actor only once that many are read and resident, so that one
/// whose index page is late never leaves a hole.
pub(super) fn count_children(entries: &mut [Entry], tree: &[HlodNode]) {
    for cell in 0..entries.len() {
        if let (true, Some(parent)) = (entries[cell].stands(), tree[cell].parent) {
            entries[parent].children += 1;
        }
    }
}

/// The heads and the finer bundles of `cells`, one per cell of `tree` in its order: `payload`, their bundles end to end,
/// becomes the binary, each cell's records and rows laid before its bundles. The bundles move in
/// place, the last cell's first, so the binary is never held twice.
pub(super) fn with_heads(
    payload: &mut Vec<u8>,
    tree: &[HlodNode],
    cells: &[CellRecords],
) -> Result<Vec<Entry>> {
    // Gathered first: of several refusals, the first cell's is told, whatever the threads.
    let encoded: Vec<Result<Vec<u8>>> = cells.par_iter().map(|cell| cell.encode()).collect();
    let records: Vec<Vec<u8>> = encoded.into_iter().collect::<Result<_>>()?;
    let mut offset = 0;
    let mut entries = Vec::with_capacity(cells.len());
    for (cell, records) in cells.iter().zip(&records) {
        let bundles = &cell.laid.bundles[cell.own.bundles.clone()];
        let length = |bundles: &[Bundle]| bundles.iter().map(|bundle| bundle.bytes).sum::<usize>();
        let before = records.len() + cell.rows.len();
        entries.push(Entry {
            cell: cell.cell,
            counts: cell.counts(),
            offset,
            records: records.len(),
            head: before + length(&bundles[..cell.own.roots]),
            bytes: before + length(bundles),
            sha256: [0; 32],
            children: 0,
        });
        offset += before + length(bundles);
    }
    payload.resize(offset, 0);
    for ((cell, records), entry) in cells.iter().zip(&records).zip(&entries).rev() {
        let bundles = &cell.laid.bundles[cell.own.bundles.clone()];
        let rows_at = entry.offset + records.len();
        let pages_at = rows_at + cell.rows.len();
        if let Some(first) = bundles.first() {
            let length = entry.offset + entry.bytes - pages_at;
            payload.copy_within(first.start..first.start + length, pages_at);
        }
        payload[entry.offset..rows_at].copy_from_slice(records);
        payload[rows_at..pages_at].copy_from_slice(cell.rows);
    }
    (entries.par_iter_mut()).for_each(|entry| {
        entry.sha256 = digest_bytes(&payload[entry.offset..entry.offset + entry.head]);
    });
    count_children(&mut entries, tree);
    Ok(entries)
}
