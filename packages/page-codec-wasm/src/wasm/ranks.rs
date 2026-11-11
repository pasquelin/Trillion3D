//! Raw ABI of the retained ranks' marks (`../ranks.rs`) for the streaming host
//! (`packages/sdk-browser/src/geometry/streaming/hostRanks.ts`): byte offsets into `arena_alloc`
//! reservations, like `encode.rs`, the tables made when the catalogue opens or grows, never in a
//! frame. Nothing is held: the answer is the `marked` block, its count returned.

use crate::ranks::{mark_ranks, RankPass, RankTables};
use crate::wasm::math::{view, view_mut, view_or_empty};

/// Marks one pass of the retained ranks into `marked` and returns their count: the bootstrap,
/// shown and cut lists of packed pages, then the bundles of each page of the cut (`mark_ranks`).
/// `lists` is a block of three words, the byte offset of each list in that order, and `lens` their
/// three lengths: each list is read where it lives, anywhere in memory, and one of length 0 may
/// have any offset. Every table is 32-bit words, a rank -1 for none:
/// - by packed page, `pages` of them: `rank_of`, and the per-page table `page_starts`
///   (`pages + 1` words) over `page_ranks`;
/// - by rank, `capacity` of them: the rank table `starts` (`capacity + 1` words) over `ranks`, and
///   `tabled`; the stamps `passes` and `closed`, and `marked`, kept from one pass to the next.
///
/// `pass` is never 0 nor a stamp an earlier pass left (`RankPass::pass`). A table of no rank marks
/// none.
///
/// # Safety
/// Every offset must lie in a live `arena_alloc` reservation of the size it states, `marked`,
/// `passes` and `closed` apart from every other; the three lists must overlap none of these three
/// blocks the kernel writes, and name pages below `pages`; the starts are offsets within their
/// tables.
#[no_mangle]
pub unsafe extern "C" fn ranks_mark(
    rank_of: u32,
    pages: u32,
    starts: u32,
    ranks: u32,
    tabled: u32,
    page_starts: u32,
    page_ranks: u32,
    lists: u32,
    lens: u32,
    passes: u32,
    closed: u32,
    pass: u32,
    capacity: u32,
    marked: u32,
) -> u32 {
    if capacity == 0 {
        return 0;
    }
    let (pages, capacity) = (pages as usize, capacity as usize);
    let starts: &[u32] = view(starts, capacity + 1);
    let page_starts: &[u32] = view(page_starts, pages + 1);
    let tables = RankTables {
        rank_of: view_or_empty(rank_of, pages),
        starts,
        ranks: view_or_empty(ranks, starts[capacity] as usize),
        tabled: view(tabled, capacity),
        page_starts,
        page_ranks: view_or_empty(page_ranks, page_starts[pages] as usize),
    };
    let lens: &[u32] = view(lens, 3);
    let at: &[u32] = view(lists, 3);
    let list = |k: usize| view_or_empty::<u32>(at[k], lens[k] as usize);
    let pass = RankPass {
        passes: view_mut(passes, capacity),
        closed: view_mut(closed, capacity),
        marked: view_mut(marked, capacity),
        pass,
    };
    mark_ranks(&tables, [list(0), list(1), list(2)], pass) as u32
}
