//! Raw ABI of the retained ranks' marks (`../ranks.rs`) for the streaming host
//! (`packages/sdk-browser/src/geometry/streaming/hostRanks.ts`): byte offsets into `arena_alloc`
//! reservations, like `encode.rs`, the tables made when the catalogue opens or grows, never in a
//! frame. Nothing is held: the answer is the `marked` block, its count returned.

use crate::ranks::{mark_ranks, RankPass, RankTables};
use crate::wasm::math::{view, view_mut, view_or_empty};
use core::ops::Range;

/// Bytes of a page of linear memory.
const PAGE_BYTES: u64 = 65_536;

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
/// `pass` is any stamp but 0 and those an earlier pass left (`RankPass::pass`). A table of no rank
/// or of no page marks none.
///
/// Before it reads a list or a table, the kernel traps on one that is not aligned to its words,
/// starts at address 0, runs past the memory or overlaps `passes`, `closed` or `marked`, and on
/// those three overlapping one another: a wrong offset the host hands is never read as pages, nor
/// written over what the kernel reads.
///
/// # Safety
/// Every offset must lie in a live `arena_alloc` reservation of the size it states — `lists` and
/// `lens` three words each, each of the three lists one of at least `lens[k]` words —, `passes`,
/// `closed` and `marked` apart from every other block; the lists name pages below `pages`, and the
/// starts are offsets within their tables.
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
    if capacity == 0 || pages == 0 {
        return 0;
    }
    let written = [passes, closed, marked].map(|offset| words(offset, capacity));
    for (k, block) in written.iter().enumerate() {
        assert!(written[k + 1..].iter().all(|other| apart(block, other)));
    }
    // Each block read, apart from the written ones: `rank_of` first, which bounds `pages + 1`.
    let read = |offset: u32, count: u32| {
        let block = words(offset, count);
        assert!(written.iter().all(|other| apart(&block, other)));
    };
    for (offset, count) in [(lists, 3), (lens, 3), (rank_of, pages), (tabled, capacity)] {
        read(offset, count);
    }
    read(starts, capacity + 1);
    read(page_starts, pages + 1);
    let lens: &[u32] = view(lens, 3);
    let at: &[u32] = view(lists, 3);
    for (&offset, &len) in at.iter().zip(lens) {
        read(offset, len);
    }
    let (pages, capacity) = (pages as usize, capacity as usize);
    let starts: &[u32] = view(starts, capacity + 1);
    let page_starts: &[u32] = view(page_starts, pages + 1);
    read(ranks, starts[capacity]);
    read(page_ranks, page_starts[pages]);
    let tables = RankTables {
        rank_of: view_or_empty(rank_of, pages),
        starts,
        ranks: view_or_empty(ranks, starts[capacity] as usize),
        tabled: view(tabled, capacity),
        page_starts,
        page_ranks: view_or_empty(page_ranks, page_starts[pages] as usize),
    };
    let list = |k: usize| view_or_empty::<u32>(at[k], lens[k] as usize);
    let pass = RankPass {
        passes: view_mut(passes, capacity),
        closed: view_mut(closed, capacity),
        marked: view_mut(marked, capacity),
        pass,
    };
    mark_ranks(&tables, [list(0), list(1), list(2)], pass) as u32
}

/// The bytes of `count` words at `offset`, a trap unless they are aligned, start past address 0
/// and end inside the memory, without wrapping; none for no word, whatever `offset` holds.
fn words(offset: u32, count: u32) -> Range<u64> {
    if count == 0 {
        return 0..0;
    }
    let end = u64::from(offset) + 4 * u64::from(count);
    let memory = core::arch::wasm32::memory_size::<0>() as u64 * PAGE_BYTES;
    assert!(offset != 0 && offset % 4 == 0 && end <= memory);
    u64::from(offset)..end
}

/// Whether two byte ranges share no byte: an empty one shares none.
fn apart(a: &Range<u64>, b: &Range<u64>) -> bool {
    a.is_empty() || b.is_empty() || a.end <= b.start || b.end <= a.start
}
