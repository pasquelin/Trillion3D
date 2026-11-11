//! THE RETAINED RANKS' MARKS, the streaming host's
//! (`sdk-browser/src/geometry/streaming/hostRanks.ts`, through `wasm/ranks.rs`): the request ranks
//! a frame keeps, each once, in the order they are marked — the bootstrap list's, the shown list's,
//! the cut's, then the bundles each page of the cut is installed after. The host's one difference
//! (`createCutDelta.apply`) then names what entered and what left; nothing here holds the set.
//!
//! Every input is integers, made when the catalogue opens or grows and never in a frame: the lists
//! name packed pages, a page's rank is `rank_of[page]`, and a rank's bundles are request ranks. A
//! rank is `tabled` when every page of it names the same bundles — every rank of a compiled
//! catalogue is — and its bundles are then read once a pass from the rank table; a page whose rank
//! is untabled, past the table or missing is closed from its own bundles, the per-page table, which
//! holds only those pages. Either way the marks are the same, in the same order.
//!
//! A mark is a stamp, never cleared: rank `r` is marked in the pass when `passes[r]` holds the
//! pass, and its bundles were walked in it when `closed[r]` does.

/// The catalogue's tables, by packed page and by rank.
pub struct RankTables<'a> {
    /// Each packed page's request rank, -1 for none.
    pub rank_of: &'a [i32],
    /// Rank `r`'s bundles, as ranks: `ranks[starts[r]..starts[r + 1]]`, -1 for a bundle without
    /// one. `starts` holds an entry a rank of the table and one more.
    pub starts: &'a [u32],
    pub ranks: &'a [i32],
    /// Not 0 when every page of rank `r` names the bundles its entry holds.
    pub tabled: &'a [u32],
    /// The bundles of the pages that are not closed from the rank table — their rank untabled, past
    /// the table or missing —, as ranks: `page_ranks[page_starts[p]..page_starts[p + 1]]`, empty
    /// for every other page. `page_starts` holds an entry a packed page and one more.
    pub page_starts: &'a [u32],
    pub page_ranks: &'a [i32],
}

/// What a pass marks into, kept from one pass to the next: a slot a rank of the table each.
pub struct RankPass<'a> {
    /// The pass each rank was last marked in, and the pass its bundles were last walked in.
    pub passes: &'a mut [u32],
    pub closed: &'a mut [u32],
    /// The ranks the pass marks, in marking order: room for every rank of the table.
    pub marked: &'a mut [i32],
    /// This pass's stamp: any stamp but 0, which a fresh slot holds, and those `passes` and
    /// `closed` hold from earlier passes — the host counts passes from 1 and, after pass
    /// `0xffff_fffe`, zeroes both and starts again at 1.
    pub pass: u32,
}

/// The marks of one pass and their count.
struct Marks<'a> {
    pass: RankPass<'a>,
    count: usize,
}

impl Marks<'_> {
    /// `rank`'s slot: a rank from 0 below the table's capacity. -1, read unsigned, is past it.
    #[inline(always)]
    fn slot(&self, rank: i32) -> Option<usize> {
        let slot = rank as u32 as usize;
        (slot < self.pass.passes.len()).then_some(slot)
    }

    /// Marks `rank`, once a pass; a rank without a slot names no address and is never marked.
    #[inline(always)]
    fn mark(&mut self, rank: i32) {
        let Some(slot) = self.slot(rank) else {
            return;
        };
        let stamp = &mut self.pass.passes[slot];
        if *stamp != self.pass.pass {
            *stamp = self.pass.pass;
            self.pass.marked[self.count] = rank;
            self.count += 1;
        }
    }

    /// Whether the pass closed `slot` already.
    #[inline(always)]
    fn closed(&self, slot: usize) -> bool {
        self.pass.closed[slot] == self.pass.pass
    }

    /// Closes `slot` in the pass.
    #[inline(always)]
    fn close(&mut self, slot: usize) {
        self.pass.closed[slot] = self.pass.pass;
    }
}

/// Marks the ranks of `lists` — the bootstrap, shown and cut lists, as packed pages — then the
/// bundles of each page of the cut, a rank's once a pass: the bundles of a tabled rank from the
/// rank table, the others from the page's own. A rank with no bundle is not closed, and the closed
/// check comes before a rank's bundles are walked, as the host's walk on records did. Writes the
/// marked ranks into `pass.marked` and returns their count.
///
/// A rank the pass closed is passed over before its entry is read: it was closed from bundles, so
/// the walk on records would pass it over too, whatever this page's entry holds.
pub fn mark_ranks(tables: &RankTables, lists: [&[u32]; 3], pass: RankPass) -> usize {
    let mut marks = Marks { pass, count: 0 };
    for list in lists {
        for &page in list {
            marks.mark(tables.rank_of[page as usize]);
        }
    }
    for &page in lists[2] {
        let page = page as usize;
        let slot = marks.slot(tables.rank_of[page]);
        if slot.is_some_and(|slot| marks.closed(slot)) {
            continue;
        }
        let bundles = match slot {
            Some(slot) if tables.tabled[slot] != 0 => table(tables.starts, tables.ranks, slot),
            _ => entry(tables.page_starts, tables.page_ranks, page),
        };
        if bundles.is_empty() {
            continue;
        }
        if let Some(slot) = slot {
            marks.close(slot);
        }
        for &rank in bundles {
            marks.mark(rank);
        }
    }
    marks.count
}

/// Entry `at` of a table: `ranks[starts[at]..starts[at + 1]]`.
#[inline(always)]
fn entry<'a>(starts: &[u32], ranks: &'a [i32], at: usize) -> &'a [i32] {
    &ranks[starts[at] as usize..starts[at + 1] as usize]
}

#[cfg(test)]
mod tests;

// A tabled rank's entry: `entry` itself, its reads counted in the crate's tests (`tests::table`).
// Declared last, so that no line above moves: the module carries each check's line and column.
#[cfg(not(test))]
use self::entry as table;

#[cfg(test)]
use tests::table;
