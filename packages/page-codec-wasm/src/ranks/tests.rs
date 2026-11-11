use oracle::{reference, Host, Page};
use std::ops::Range;
use trillion3d_math::sequence::random::xorshift64;

mod oracle;

/// A number below `bound`, 0 for 0.
fn below(state: &mut u64, bound: usize) -> usize {
    match bound {
        0 => 0,
        _ => (xorshift64(state) % bound as u64) as usize,
    }
}

/// `count` pages added to `pages`, ranked in `ranks` — none one time in six, past `capacity` one
/// time in eight —, each naming up to five bundles among every page (a page without a rank is a
/// bundle without one): a rank's pages name its first page's bundles, but one time in five a page
/// names its own and its rank is untabled.
fn add_pages(
    state: &mut u64,
    pages: &mut Vec<Page>,
    count: usize,
    ranks: Range<usize>,
    capacity: usize,
) {
    let first = pages.len();
    for _ in 0..count {
        let rank = match below(state, 24) {
            0..=3 => None,
            4..=6 => Some(capacity + below(state, 3)),
            _ => Some(ranks.start + below(state, ranks.len())),
        };
        let rank = rank.map(|rank| rank as u32);
        pages.push(Page {
            rank,
            deps: Vec::new(),
        });
    }
    for at in first..pages.len() {
        let rank = pages[at].rank;
        let shared = pages[..at]
            .iter()
            .find(|page| rank.is_some() && page.rank == rank);
        pages[at].deps = match shared.map(|page| page.deps.clone()) {
            Some(deps) if below(state, 5) != 0 => deps,
            _ => {
                let length = below(state, 6);
                (0..length).map(|_| below(state, pages.len())).collect()
            }
        };
    }
}

/// Three lists of up to `longest` pages among `pages`, duplicates and empty lists among them.
fn lists(state: &mut u64, pages: usize, longest: usize) -> [Vec<u32>; 3] {
    [(); 3].map(|_| {
        let length = below(state, longest + 1);
        (0..length).map(|_| below(state, pages) as u32).collect()
    })
}

/// The kernel against the reference, twelve passes from `first_pass`, the catalogue grown after
/// the sixth.
fn compare(seed: u64, first_pass: u32) {
    let mut state = seed;
    let mut capacity = below(&mut state, 20);
    let mut pages = Vec::new();
    let count = 1 + below(&mut state, 60);
    add_pages(&mut state, &mut pages, count, 0..capacity, capacity);
    let mut host = Host::new(&pages, capacity, first_pass);
    for round in 0..12 {
        if round == 6 {
            // New ranks past the old capacity, and pages added to held ranks, which may untable
            // them.
            capacity += 1 + below(&mut state, 10);
            let count = 1 + below(&mut state, 30);
            add_pages(&mut state, &mut pages, count, 0..capacity, capacity);
            host.grow(&pages, capacity);
        }
        let [b, s, c] = lists(&mut state, pages.len(), 40);
        let got = host.run([&b, &s, &c]);
        let want = reference(&pages, &host.closures, [&b, &s, &c]);
        assert_eq!(got, want, "seed {seed}, pass {}, round {round}", host.pass);
    }
}

#[test]
fn the_marks_equal_the_walk_on_records_on_random_catalogues() {
    for seed in 1..=400u64 {
        compare(seed * 0x9e37_79b9, 0);
    }
}

#[test]
fn the_marks_hold_across_the_pass_wrap() {
    // Passes u32::MAX - 1 and u32::MAX, then the stamps zeroed and 1 again.
    for seed in 1..=100u64 {
        compare(seed * 0x5851_f42d, u32::MAX - 2);
    }
}

#[test]
fn a_stamp_left_from_an_earlier_cycle_is_cleared_at_the_wrap() {
    // Stamps 1 to 3 in every slot, as a host past its wrap holds them: the passes after the next
    // wrap take those stamps, and still mark every rank.
    let mut state = 0x2545_f491;
    let capacity = 16;
    let mut pages = Vec::new();
    add_pages(&mut state, &mut pages, 48, 0..capacity, capacity);
    let mut host = Host::new(&pages, capacity, u32::MAX - 1);
    let slots = host.passes.iter_mut().zip(host.closed.iter_mut());
    for (at, (passes, closed)) in slots.enumerate() {
        *passes = 1 + (at % 3) as u32;
        *closed = *passes;
    }
    for _ in 0..6 {
        let [b, s, c] = lists(&mut state, pages.len(), 40);
        let want = reference(&pages, &host.closures, [&b, &s, &c]);
        assert_eq!(host.run([&b, &s, &c]), want, "pass {}", host.pass);
    }
}

#[test]
fn a_catalogue_of_emeralds_size_marks_as_the_walk_through_every_transition() {
    // Emerald's recorded shape: 22 595 pages over 1 444 ranks, a rank's pages naming its 23
    // bundles or so, every rank tabled; lists of 2 616, 13 118 and 19 493 pages over 300, 390 and
    // 769 ranks, and a second frame whose cut has five pages more.
    let mut state = 0x4d59_5df4_d0f3_3173;
    let (capacity, count) = (1444usize, 22_595usize);
    let bundles: Vec<Vec<usize>> = (0..capacity)
        .map(|_| {
            (0..below(&mut state, 47))
                .map(|_| below(&mut state, count))
                .collect()
        })
        .collect();
    let pages: Vec<Page> = (0..count)
        .map(|at| Page {
            rank: Some((at % capacity) as u32),
            deps: bundles[at % capacity].clone(),
        })
        .collect();
    // `length` pages of `ranks` ranks, each a page of its rank among the first fifteen.
    let draw = |length: usize, ranks: usize, state: &mut u64| -> Vec<u32> {
        let chosen: Vec<usize> = (0..ranks).map(|_| below(state, capacity)).collect();
        let page = |state: &mut u64| chosen[below(state, ranks)] + capacity * below(state, 15);
        (0..length).map(|_| page(state) as u32).collect()
    };
    let a = [
        draw(2616, 300, &mut state),
        draw(13_118, 390, &mut state),
        draw(19_493, 769, &mut state),
    ];
    let mut b = a.clone();
    b[2].extend(draw(5, 5, &mut state));
    let mut host = Host::new(&pages, capacity, 0);
    // First, A to B, B to A, A to A, B to B.
    for (at, frame) in [&a, &b, &a, &a, &b, &b].into_iter().enumerate() {
        let lists = [&frame[0][..], &frame[1][..], &frame[2][..]];
        let want = reference(&pages, &host.closures, lists);
        assert!(want.len() > 700, "a frame keeps most ranks: {}", want.len());
        assert_eq!(host.run(lists), want, "frame {at}");
    }
}
