//! The tests' oracle: the host's walk on records, which the marks must equal, and the kernel's
//! side as the host keeps it, its tables made from the same records.
use crate::ranks::{mark_ranks, RankPass, RankTables};

/// A packed page: its request rank, if any — below the table or past it —, and the pages of the
/// bundles it is installed after.
pub(super) struct Page {
    pub(super) rank: Option<u32>,
    pub(super) deps: Vec<usize>,
}

/// A bundle's rank as the tables hold it: -1 for none.
fn rank_word(page: &Page) -> i32 {
    page.rank.map_or(-1, |rank| rank as i32)
}

/// A page's rank as a slot of a table of `capacity` ranks: none without a rank or past the table.
fn slot(page: &Page, capacity: usize) -> Option<usize> {
    page.rank
        .map(|rank| rank as usize)
        .filter(|&rank| rank < capacity)
}

/// The rank table of `pages` up to `capacity`, as the host makes it (`rankClosures.ts`): a rank
/// is tabled when its pages name the same bundles by rank, its entry their bundles; an untabled
/// rank, or one no page names, has an empty entry.
pub(super) struct Closures {
    starts: Vec<u32>,
    ranks: Vec<i32>,
    tabled: Vec<u32>,
}

fn closures(pages: &[Page], capacity: usize) -> Closures {
    let mut entry: Vec<Option<Vec<i32>>> = vec![None; capacity];
    let mut disagree = vec![false; capacity];
    for page in pages {
        let Some(rank) = slot(page, capacity) else {
            continue;
        };
        let own: Vec<i32> = page.deps.iter().map(|&d| rank_word(&pages[d])).collect();
        match &mut entry[rank] {
            slot @ None => *slot = Some(own),
            Some(first) => disagree[rank] |= *first != own,
        }
    }
    let mut c = Closures {
        starts: vec![0],
        ranks: Vec::new(),
        tabled: Vec::new(),
    };
    for (list, &disagree) in entry.iter().zip(&disagree) {
        let tabled = list.as_ref().filter(|_| !disagree);
        c.tabled.push(u32::from(tabled.is_some()));
        c.ranks.extend(tabled.into_iter().flatten());
        c.starts.push(c.ranks.len() as u32);
    }
    c
}

/// What the walk on records does in a pass: the ranks it marks, in order, and whether it walked
/// each rank's bundles.
pub(super) struct Walk {
    pub(super) marked: Vec<i32>,
    pub(super) closed: Vec<bool>,
}

/// THE REFERENCE: the host's walk on records (`hostRanks.ts`: `markList`, `closeTabled`,
/// `closeRecord`), a set cleared each pass for the marks and one for the closed ranks.
pub(super) fn reference(pages: &[Page], c: &Closures, lists: [&[u32]; 3]) -> Walk {
    let capacity = c.tabled.len();
    let in_table = |rank: i32| (0..capacity as i32).contains(&rank);
    let (mut marked, mut seen, mut closed) =
        (Vec::new(), vec![false; capacity], vec![false; capacity]);
    let mut mark = |rank: i32, marked: &mut Vec<i32>| {
        if in_table(rank) && !seen[rank as usize] {
            seen[rank as usize] = true;
            marked.push(rank);
        }
    };
    for list in lists {
        for &page in list {
            mark(rank_word(&pages[page as usize]), &mut marked);
        }
    }
    for &page in lists[2] {
        let rec = &pages[page as usize];
        let rank = slot(rec, capacity);
        if let Some(rank) = rank.filter(|&rank| c.tabled[rank] != 0) {
            let (from, to) = (c.starts[rank], c.starts[rank + 1]);
            if from == to || closed[rank] {
                continue;
            }
            closed[rank] = true;
            for &bundle in &c.ranks[from as usize..to as usize] {
                mark(bundle, &mut marked);
            }
        } else {
            if rec.deps.is_empty() || rank.is_some_and(|rank| closed[rank]) {
                continue;
            }
            if let Some(rank) = rank {
                closed[rank] = true;
            }
            for &dep in &rec.deps {
                mark(rank_word(&pages[dep]), &mut marked);
            }
        }
    }
    Walk { marked, closed }
}

/// The kernel's side, as the host keeps it: the tables of a catalogue, made again when it grows,
/// and the stamps, new and zeroed at a growth.
pub(super) struct Host {
    rank_of: Vec<i32>,
    pub(super) closures: Closures,
    page_starts: Vec<u32>,
    page_ranks: Vec<i32>,
    pub(super) passes: Vec<u32>,
    pub(super) closed: Vec<u32>,
    marked: Vec<i32>,
    pub(super) pass: u32,
}

impl Host {
    pub(super) fn new(pages: &[Page], capacity: usize, pass: u32) -> Self {
        let mut host = Host {
            rank_of: Vec::new(),
            closures: closures(&[], 0),
            page_starts: Vec::new(),
            page_ranks: Vec::new(),
            passes: Vec::new(),
            closed: Vec::new(),
            marked: Vec::new(),
            pass,
        };
        host.grow(pages, capacity);
        host
    }

    /// The tables of `pages` at `capacity`: the per-page table holds the pages whose rank is not
    /// tabled below it.
    pub(super) fn grow(&mut self, pages: &[Page], capacity: usize) {
        self.closures = closures(pages, capacity);
        self.rank_of = pages.iter().map(rank_word).collect();
        self.page_starts = vec![0];
        self.page_ranks.clear();
        for page in pages {
            if !slot(page, capacity).is_some_and(|rank| self.closures.tabled[rank] != 0) {
                let bundles = page.deps.iter().map(|&d| rank_word(&pages[d]));
                self.page_ranks.extend(bundles);
            }
            self.page_starts.push(self.page_ranks.len() as u32);
        }
        self.passes = vec![0; capacity];
        self.closed = vec![0; capacity];
        self.marked = vec![-1; capacity];
    }

    /// The next pass's stamp: after `0xffff_fffe` the stamps zeroed and 1 again.
    pub(super) fn advance(&mut self) {
        self.pass = match self.pass {
            0xffff_fffe => {
                self.passes.fill(0);
                self.closed.fill(0);
                1
            }
            pass => pass + 1,
        };
    }

    /// The kernel's marks of the pass `advance` opened.
    pub(super) fn mark(&mut self, lists: [&[u32]; 3]) -> Vec<i32> {
        let tables = RankTables {
            rank_of: &self.rank_of,
            starts: &self.closures.starts,
            ranks: &self.closures.ranks,
            tabled: &self.closures.tabled,
            page_starts: &self.page_starts,
            page_ranks: &self.page_ranks,
        };
        let pass = RankPass {
            passes: &mut self.passes,
            closed: &mut self.closed,
            marked: &mut self.marked,
            pass: self.pass,
        };
        let count = mark_ranks(&tables, lists, pass);
        self.marked[..count].to_vec()
    }
}
