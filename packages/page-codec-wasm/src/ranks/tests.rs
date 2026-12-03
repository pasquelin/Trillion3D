use crate::partition::order::Draws;
use oracle::{reference, Host, Page};
use std::cell::Cell;
use std::ops::Range;

mod oracle;

thread_local! {
    /// The bundles this thread's kernel read off the rank table: `table`'s count.
    static TABLE_READS: Cell<usize> = const { Cell::new(0) };
}

/// A tabled rank's entry as the kernel reads it in the crate's tests (`super::table`): `entry`'s,
/// its bundles counted in `TABLE_READS`.
pub(super) fn table<'a>(starts: &[u32], ranks: &'a [i32], at: usize) -> &'a [i32] {
    let bundles = super::entry(starts, ranks, at);
    TABLE_READS.with(|reads| reads.set(reads.get() + bundles.len()));
    bundles
}

/// `count` pages added to `pages`, ranked in `ranks` — none one time in six, past `capacity` one
/// time in eight —, each naming up to five bundles among every page (a page without a rank is a
/// bundle without one): a rank's pages name its first page's bundles, but one time in five a page
/// names its own and its rank is untabled.
fn add_pages(
    draws: &mut Draws,
    pages: &mut Vec<Page>,
    count: usize,
    ranks: Range<usize>,
    capacity: usize,
) {
    let first = pages.len();
    for _ in 0..count {
        let rank = match draws.below(24) {
            0..=3 => None,
            4..=6 => Some(capacity + draws.below(3)),
            _ if ranks.is_empty() => None,
            _ => Some(ranks.start + draws.below(ranks.len())),
        };
        pages.push(Page {
            rank: rank.map(|rank| rank as u32),
            deps: Vec::new(),
        });
    }
    for at in first..pages.len() {
        let rank = pages[at].rank;
        let shared = rank.and_then(|rank| pages[..at].iter().find(|page| page.rank == Some(rank)));
        pages[at].deps = match shared.map(|page| page.deps.clone()) {
            Some(deps) if draws.below(5) != 0 => deps,
            _ => {
                let length = draws.below(6);
                (0..length).map(|_| draws.below(pages.len())).collect()
            }
        };
    }
}

/// Three lists of up to `longest` pages among `pages`, duplicates and empty lists among them.
fn lists(draws: &mut Draws, pages: usize, longest: usize) -> [Vec<u32>; 3] {
    [(); 3].map(|_| {
        let length = draws.below(longest + 1);
        (0..length).map(|_| draws.below(pages) as u32).collect()
    })
}

/// The next pass of `host` against the reference: the marks, in order, and the stamps it leaves —
/// the pass in `passes` for each rank it marks and in `closed` for each whose bundles it walks, the
/// other stamps as they stood.
fn check_pass(host: &mut Host, pages: &[Page], lists: [&[u32]; 3], context: &str) -> usize {
    host.advance();
    let (passes, closed) = (host.passes.clone(), host.closed.clone());
    let walk = reference(pages, &host.closures, lists);
    assert_eq!(
        host.mark(lists),
        walk.marked,
        "{context}, pass {}",
        host.pass
    );
    let mut marked = vec![false; passes.len()];
    for &rank in &walk.marked {
        marked[rank as usize] = true;
    }
    let stamped = |before: &[u32], set: &[bool]| -> Vec<u32> {
        let stamp = |(&old, &on): (&u32, &bool)| if on { host.pass } else { old };
        before.iter().zip(set).map(stamp).collect()
    };
    assert_eq!(host.passes, stamped(&passes, &marked), "{context}: passes");
    assert_eq!(
        host.closed,
        stamped(&closed, &walk.closed),
        "{context}: closed"
    );
    walk.marked.len()
}

/// The kernel against the reference, twelve passes after `first_pass`, the catalogue grown after
/// the sixth.
fn compare(seed: u32, first_pass: u32) {
    let mut draws = Draws::seeded(seed);
    let mut capacity = draws.below(20);
    let mut pages = Vec::new();
    let count = 1 + draws.below(60);
    add_pages(&mut draws, &mut pages, count, 0..capacity, capacity);
    let mut host = Host::new(&pages, capacity, first_pass);
    for round in 0..12 {
        if round == 6 {
            // New ranks past the old capacity, and pages added to held ranks, which may untable
            // them.
            capacity += 1 + draws.below(10);
            let count = 1 + draws.below(30);
            add_pages(&mut draws, &mut pages, count, 0..capacity, capacity);
            host.grow(&pages, capacity);
        }
        let [b, s, c] = lists(&mut draws, pages.len(), 40);
        let context = format!("seed {seed}, round {round}");
        check_pass(&mut host, &pages, [&b, &s, &c], &context);
    }
}

#[test]
fn the_marks_equal_the_walk_on_records_on_random_catalogues() {
    for seed in 1..=400u32 {
        compare(seed.wrapping_mul(0x9e37_79b9), 0);
    }
}

#[test]
fn the_marks_hold_across_the_pass_wrap() {
    // Passes 0xffff_fffd and 0xffff_fffe, then the stamps zeroed and 1 again.
    for seed in 1..=100u32 {
        compare(seed.wrapping_mul(0x5851_f42d), 0xffff_fffc);
    }
}

#[test]
fn a_stamp_of_another_pass_hides_no_rank() {
    // Every slot holds the stamp of another pass — 0, the pass before, the one after, the largest
    // two —: the kernel reads a stamp for equality with the pass alone, so each pass still marks
    // and closes as the walk. Zeroing the stamps at the wrap is the host's, proven on its side.
    let mut draws = Draws::seeded(0x2545_f491);
    let capacity = 16;
    let mut pages = Vec::new();
    add_pages(&mut draws, &mut pages, 48, 0..capacity, capacity);
    let mut host = Host::new(&pages, capacity, 1000);
    for round in 0..6 {
        let next = host.pass + 1;
        let stale = [0, next - 1, next + 1, u32::MAX, 0xffff_fffe];
        let slots = host.passes.iter_mut().zip(host.closed.iter_mut());
        for (at, (passes, closed)) in slots.enumerate() {
            *passes = stale[at % stale.len()];
            *closed = stale[(at + 2) % stale.len()];
        }
        let [b, s, c] = lists(&mut draws, pages.len(), 40);
        check_pass(&mut host, &pages, [&b, &s, &c], &format!("round {round}"));
    }
}

#[test]
fn a_tabled_rank_placed_many_times_reads_its_bundles_off_the_table_once_a_pass() {
    // Eight roots and a leaf installed after all of them, a page each: every rank is tabled. A
    // placement more of the leaf finds its rank closed and reads no bundle again, where walking its
    // entry again would read eight more, which marks and stamps alike would never show.
    let mut pages: Vec<Page> = (0..8)
        .map(|rank| Page {
            rank: Some(rank),
            deps: Vec::new(),
        })
        .collect();
    pages.push(Page {
        rank: Some(8),
        deps: (0..8).collect(),
    });
    let mut host = Host::new(&pages, 9, 0);
    let mut read = |cut: &[u32]| {
        TABLE_READS.with(|reads| reads.set(0));
        check_pass(&mut host, &pages, [&[], &[], cut], &format!("cut {cut:?}"));
        TABLE_READS.with(Cell::get)
    };
    assert_eq!(read(&[8]), 8, "one placement reads the leaf's bundles");
    assert_eq!(read(&[8, 8, 8]), 8, "two placements more read none again");
}

#[test]
fn a_catalogue_of_emeralds_size_marks_as_the_walk_through_every_transition() {
    // Emerald's recorded shape: 22 595 pages over 1 444 ranks, a rank's pages naming its 23
    // bundles or so, every rank tabled; lists of 2 616, 13 118 and 19 493 pages over 300, 390 and
    // 769 ranks, and a second frame whose cut has five pages more.
    let mut draws = Draws::seeded(0x4d59_5df4);
    let (capacity, count) = (1444usize, 22_595usize);
    let bundles: Vec<Vec<usize>> = (0..capacity)
        .map(|_| (0..draws.below(47)).map(|_| draws.below(count)).collect())
        .collect();
    let pages: Vec<Page> = (0..count)
        .map(|at| Page {
            rank: Some((at % capacity) as u32),
            deps: bundles[at % capacity].clone(),
        })
        .collect();
    // `length` pages of `ranks` ranks, each a page of its rank among the first fifteen.
    let draw = |length: usize, ranks: usize, draws: &mut Draws| -> Vec<u32> {
        let chosen: Vec<usize> = (0..ranks).map(|_| draws.below(capacity)).collect();
        let page = |draws: &mut Draws| chosen[draws.below(ranks)] + capacity * draws.below(15);
        (0..length).map(|_| page(draws) as u32).collect()
    };
    let a = [
        draw(2616, 300, &mut draws),
        draw(13_118, 390, &mut draws),
        draw(19_493, 769, &mut draws),
    ];
    let mut b = a.clone();
    b[2].extend(draw(5, 5, &mut draws));
    let mut host = Host::new(&pages, capacity, 0);
    // First, A to B, B to A, A to A, B to B.
    for (at, frame) in [&a, &b, &a, &a, &b, &b].into_iter().enumerate() {
        let lists = [&frame[0][..], &frame[1][..], &frame[2][..]];
        let kept = check_pass(&mut host, &pages, lists, &format!("frame {at}"));
        assert!(kept > 700, "a frame keeps most ranks: {kept}");
    }
}
