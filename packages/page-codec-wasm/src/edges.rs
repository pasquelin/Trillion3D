//! THE WELD AND THE DIRECTED EDGES of a triangle list, one for the clusterer (`clusters.rs`) and
//! the compiler's DAG (`geometry-rust/src/dag/clusters.rs`): vertices made one by their
//! position, and the edges between two positions, each found with those running it back.
use trillion3d_math::scalar::normalized_bits;

/// The position of vertex `id` as bits, `-0` written as `+0`: equal coordinates, equal keys.
pub fn position_key(positions: &[f32], id: u32) -> [u32; 3] {
    let i = id as usize * 3;
    [i, i + 1, i + 2].map(|at| normalized_bits(positions[at]))
}

/// The rank of the first corner of `indices` naming each of `count` vertices, `u32::MAX` for a
/// vertex never named.
pub fn first_uses(count: usize, indices: &[u32]) -> Vec<u32> {
    let mut first = vec![u32::MAX; count];
    for (rank, &id) in indices.iter().enumerate() {
        if let Some(slot) = first.get_mut(id as usize).filter(|r| **r == u32::MAX) {
            *slot = rank as u32;
        }
    }
    first
}

/// The canonical vertex of each of `count` vertices, from the named ones as (key, first use,
/// vertex) sorted: each run of one key goes to its first, the vertex of earliest first use; a
/// vertex not listed stays its own.
pub fn canonical<K: Eq>(count: usize, sorted: &[(K, u32, u32)]) -> Vec<u32> {
    let mut canonical: Vec<u32> = (0..count as u32).collect();
    for run in sorted.chunk_by(|x, y| x.0 == y.0) {
        let head = run[0].2;
        run.iter()
            .for_each(|&(_, _, v)| canonical[v as usize] = head);
    }
    canonical
}

/// Canonical vertex per `key` (`canonical`): each vertex `indices` names takes the first in
/// their order with its key; one the list never names stays its own.
pub fn weld_by<K: Ord>(count: usize, indices: &[u32], key: impl Fn(u32) -> K) -> Vec<u32> {
    let first = first_uses(count, indices);
    let mut named: Vec<(K, u32, u32)> = (0..count as u32)
        .filter(|&v| first[v as usize] != u32::MAX)
        .map(|v| (key(v), first[v as usize], v))
        .collect();
    named.sort_unstable();
    canonical(count, &named)
}

/// Directed edges, each from one position to another with a tag (an edge, a cluster, a group),
/// sorted, in runs of one (from, to), each run with the run that goes the other way.
pub struct DirectedEdges {
    /// (from, to, tag), sorted.
    pub edges: Vec<(u32, u32, u32)>,
    /// Where each run starts, then where the last ends.
    starts: Vec<usize>,
    /// Per run, the run going the other way, `u32::MAX` for none.
    back: Vec<u32>,
}

impl DirectedEdges {
    /// The runs of `edges`, which `sort` puts in increasing order (a pool may sort them). Each
    /// run's way back, its key turned around, is found by sorting those keys and walking them
    /// along the runs: the runs' keys are in the same order.
    pub fn of(mut edges: Vec<(u32, u32, u32)>, sort: impl Fn(&mut [(u32, u32, u32)])) -> Self {
        sort(&mut edges);
        let mut starts: Vec<usize> = Vec::new();
        for (at, e) in edges.iter().enumerate() {
            if at == 0 || (edges[at - 1].0, edges[at - 1].1) != (e.0, e.1) {
                starts.push(at);
            }
        }
        let key = |run: usize| (edges[starts[run]].0, edges[starts[run]].1);
        let runs = starts.len();
        let mut turned: Vec<(u32, u32, u32)> = (0..runs)
            .map(|run| (key(run).1, key(run).0, run as u32))
            .collect();
        sort(&mut turned);
        let mut back = vec![u32::MAX; runs];
        let mut at = 0;
        for &(from, to, run) in &turned {
            while at < runs && key(at) < (from, to) {
                at += 1;
            }
            if at < runs && key(at) == (from, to) {
                back[run as usize] = at as u32;
            }
        }
        starts.push(edges.len());
        Self {
            edges,
            starts,
            back,
        }
    }

    pub fn runs(&self) -> usize {
        self.starts.len() - 1
    }

    /// The edges of run `run`.
    pub fn run(&self, run: usize) -> &[(u32, u32, u32)] {
        &self.edges[self.starts[run]..self.starts[run + 1]]
    }

    /// The run going the other way from run `run`.
    pub fn back(&self, run: usize) -> Option<usize> {
        let back = self.back[run];
        (back != u32::MAX).then_some(back as usize)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use trillion3d_math::sequence::random::xorshift64;

    // Behaviour: each run's way back is the run a search of the keys finds: no edge, one edge, an
    // edge from a position to itself, runs of several edges, runs with no way back.
    #[test]
    fn each_run_finds_the_run_going_the_other_way() {
        let sorted = |edges: &mut [(u32, u32, u32)]| edges.sort_unstable();
        let none = DirectedEdges::of(Vec::new(), sorted);
        assert_eq!(none.runs(), 0);
        let one = DirectedEdges::of(vec![(4, 2, 0)], sorted);
        assert_eq!((one.runs(), one.back(0)), (1, None));
        let itself = DirectedEdges::of(vec![(3, 3, 0)], sorted);
        assert_eq!(itself.back(0), Some(0));
        let mut state = 0x51_7c_c1_b7_u64;
        for case in 0..3000 {
            let positions = 2 + case % 30;
            let count = xorshift64(&mut state) as usize % 200;
            let edges: Vec<(u32, u32, u32)> = (0..count as u32)
                .map(|tag| {
                    let word = xorshift64(&mut state);
                    let end = |bits: u32| (word >> bits) % positions as u64;
                    (end(0) as u32, end(32) as u32, tag)
                })
                .collect();
            let directed = DirectedEdges::of(edges, sorted);
            let key = |run: usize| (directed.run(run)[0].0, directed.run(run)[0].1);
            let keys: Vec<(u32, u32)> = (0..directed.runs()).map(key).collect();
            for (run, &(from, to)) in keys.iter().enumerate() {
                assert_eq!(directed.back(run), keys.binary_search(&(to, from)).ok());
            }
        }
    }
}
