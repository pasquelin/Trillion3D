//! The border of a group's simplification: its children's external edges (`clusters.rs`) less
//! those another of its children runs, the positions their ends lock, and the count each takes
//! back when a solve leaves it end to end as it was. Beside it, the border a cut made of the whole
//! mesh (`cut_border`), which every group of every level keeps as it locks its own, and the
//! clusters a solve needs to hold it (`cut_clusters`).
use trillion3d_math::geometry::triangle::next_corner;
use trillion3d_page_codec::clusters::{Linking, Links};
use trillion3d_page_codec::edges::position_key;
use trillion3d_page_codec::hash::{word_map, WordMap, WordSet};

/// The bits of the positions of the edge from vertex `a` to vertex `b` of `positions`, as they
/// are: an edge a solve keeps keeps them.
fn edge_key(positions: &[f32], a: u32, b: u32) -> [u32; 6] {
    let (a, b) = (a as usize * 3, b as usize * 3);
    [a, a + 1, a + 2, b, b + 1, b + 2].map(|at| positions[at].to_bits())
}

/// A group's border: per corner of the group, its external edges once its own children's are
/// taken away (`outer`), which a solve that leaves the group as it was keeps; the canonical
/// vertices their ends lie at, locked; and each such edge with its count, the last corner's of
/// equal edges, which a solve's edges take back (`kept`).
pub(super) struct Border {
    pub outer: Vec<u8>,
    locked: Vec<u32>,
    edges: WordMap<[u32; 6], u8>,
}

impl Border {
    /// The border of the group whose `corners` — its children's triangles, one child after the
    /// other, `outer` each child's counts — lie over the level's `positions`, `weld` its canonical
    /// vertex per position. A corner keeps its child's count less every link of its edge, among
    /// the group's edges linked as a re-split links them (`Linking::Resplit`), to an edge of
    /// another child, never under zero.
    pub fn of(positions: &[f32], weld: &[u32], corners: &[u32], outer: &[&[u8]]) -> Self {
        let at = |e: usize| weld[corners[e] as usize];
        let links = Links::of_ends(
            corners.len(),
            |e| (at(e), at(next_corner(e))),
            Linking::Resplit,
        );
        let mut counts = Vec::with_capacity(corners.len());
        let mut low = 0;
        for child in outer {
            let own = low..low + child.len();
            for (e, &count) in own.clone().zip(child.iter()) {
                let mut left = i32::from(count);
                links.each(e, |o| left -= i32::from(!own.contains(&(o as usize))));
                counts.push(left.max(0) as u8);
            }
            low = own.end;
        }
        let mut locked = Vec::new();
        let mut edges = word_map(0);
        for (e, &count) in counts.iter().enumerate().filter(|&(_, &count)| count != 0) {
            let (a, b) = (corners[e], corners[next_corner(e)]);
            locked.extend([weld[a as usize], weld[b as usize]]);
            edges.insert(edge_key(positions, a, b), count);
        }
        locked.sort_unstable();
        locked.dedup();
        Self {
            outer: counts,
            locked,
            edges,
        }
    }

    /// Whether the group's simplification locks the position whose canonical vertex is
    /// `canonical`: an end of one of its external edges lies there.
    pub fn locks(&self, canonical: u32) -> bool {
        self.locked.binary_search(&canonical).is_ok()
    }

    /// The external edges of a solve's triangles `indices` over `positions`: an edge still one of
    /// the border's, end to end, takes its count back; any other counts none.
    pub fn kept(&self, positions: &[f32], indices: &[u32]) -> Vec<u8> {
        (0..indices.len())
            .map(|e| {
                let key = edge_key(positions, indices[e], indices[next_corner(e)]);
                self.edges.get(&key).copied().unwrap_or(0)
            })
            .collect()
    }
}

/// How near a face of its box a position lies on it, in parts of the box's largest side: a
/// millimetre over a kilometre, past the rounding a transform leaves on a straight cut.
const ON_FACE: f32 = 1e-6;

/// How deep across a face the box must be for the face to be a cut, in parts of its largest side:
/// a tile, a block, a wall's end are cut along their faces; a ribbon's long sides are only where it
/// ends, thin.
const DEEP: f32 = 1.0 / 8.0;

/// The positions of the border a cut made of the surface of the triangles `indices` over
/// `positions`: the ends of each edge one triangle alone runs — its positions one whatever copies
/// draw them — that lies on a face of the box around those triangles (within `ON_FACE`) while its
/// triangle leaves that face, the surface meeting the face across, the box at least `DEEP` across
/// it. So a tile or a chunk cut out of a larger surface along its box ends where its neighbour
/// begins, and both keep that line whatever each is simplified to: a border each simplified apart
/// opened a crack between them, the sky seen through it. An edge of a sheet lying in the face — a
/// pane on the facade a box closes — is none, nor a ribbon's long sides, nor one whose ends lie
/// within `ON_FACE` of each other — a sphere's pole drawn by copies a rounding apart —, nor any edge
/// inside the box — a card, a leaf —: every other open border stays free, as the reference leaves
/// it.
pub fn cut_border(positions: &[f32], indices: &[u32]) -> WordSet<[u32; 3]> {
    let point = |key: [u32; 3]| key.map(f32::from_bits);
    let (mut low, mut high) = ([f32::INFINITY; 3], [f32::NEG_INFINITY; 3]);
    for &v in indices {
        for (axis, x) in point(position_key(positions, v)).into_iter().enumerate() {
            low[axis] = low[axis].min(x);
            high[axis] = high[axis].max(x);
        }
    }
    let side = (0..3)
        .map(|axis| high[axis] - low[axis])
        .fold(0.0, f32::max);
    let near = side * ON_FACE;
    let deep: [bool; 3] = std::array::from_fn(|axis| high[axis] - low[axis] >= side * DEEP);
    // Per edge, both ways one, the triangles that run it and the corner the last one leaves out.
    let mut runs: WordMap<([u32; 3], [u32; 3]), (u32, [u32; 3])> = word_map(indices.len());
    for &[a, b, c] in indices.as_chunks::<3>().0 {
        let [a, b, c] = [a, b, c].map(|v| position_key(positions, v));
        for (from, to, other) in [(a, b, c), (b, c, a), (c, a, b)] {
            let run = runs
                .entry((from.min(to), from.max(to)))
                .or_insert((0, other));
            *run = (run.0 + 1, other);
        }
    }
    let mut cut = WordSet::default();
    for (&(from, to), &(count, other)) in &runs {
        if count != 1 || from == to {
            continue;
        }
        let [a, b, c] = [from, to, other].map(point);
        // Ends within a rounding of each other — a pole's copies — make no edge.
        if (0..3).all(|axis| (a[axis] - b[axis]).abs() <= near) {
            continue;
        }
        let across = (0..3).filter(|&axis| deep[axis]).any(|axis| {
            let on = |p: [f32; 3], face: f32| (p[axis] - face).abs() <= near;
            [low[axis], high[axis]]
                .into_iter()
                .any(|face| on(a, face) && on(b, face) && !on(c, face))
        });
        if across {
            cut.insert(from);
            cut.insert(to);
        }
    }
    cut
}

/// The clusters a solve of the vertices `corners` name over `positions` needs to keep every
/// position of the border a cut made, `cut`, that they use: a triangulation of a border's `b`
/// positions alone holds `b - 2` triangles, so about one triangle a position, at the triangles a
/// cluster of a solve holds (`DAG_CLUSTER_TRIANGLES - 2`). None for none.
pub(super) fn cut_clusters(
    cut: &WordSet<[u32; 3]>,
    positions: &[f32],
    corners: impl IntoIterator<Item = u32>,
) -> usize {
    if cut.is_empty() {
        return 0;
    }
    let mut used = WordSet::default();
    for v in corners {
        let key = position_key(positions, v);
        if cut.contains(&key) {
            used.insert(key);
        }
    }
    used.len().div_ceil(super::DAG_CLUSTER_TRIANGLES - 2)
}
