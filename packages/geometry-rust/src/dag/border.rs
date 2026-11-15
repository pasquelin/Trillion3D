//! The border of a group's simplification: its children's external edges (`clusters.rs`) less
//! those another of its children runs, the positions their ends lock, and the count each takes
//! back when a solve leaves it end to end as it was. Beside it, the border a cut made of the whole
//! mesh (`cut_border`, `border/cut.rs`), which every group of every level locks as its own, and the
//! clusters a solve needs to hold it (`cut_clusters`).
mod cut;

pub use cut::cut_border;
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
/// vertices their ends lie at and those of the border a cut made of the mesh, locked; each such
/// edge with its count, the last corner's of equal edges, which a solve's edges take back
/// (`kept`); and the clusters a solve needs to hold the border a cut made (`holding`,
/// `cut_clusters`).
pub(super) struct Border {
    pub outer: Vec<u8>,
    pub holding: usize,
    locked: Vec<u32>,
    edges: WordMap<[u32; 6], u8>,
}

impl Border {
    /// The border of the group whose `corners` — its children's triangles, one child after the
    /// other, `outer` each child's counts — lie over the level's `positions`, `weld` its canonical
    /// vertex per position and `cut` the positions of the border a cut made of the mesh
    /// (`cut_border`). A corner keeps its child's count less every link of its edge, among the
    /// group's edges linked as a re-split links them (`Linking::Resplit`), to an edge of another
    /// child, never under zero.
    pub fn of(
        positions: &[f32],
        (weld, cut): (&[u32], &WordSet<[u32; 3]>),
        corners: &[u32],
        outer: &[&[u8]],
    ) -> Self {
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
        // The border a cut made of the mesh is held as the group's own: every corner on it locked.
        let mut locked = Vec::new();
        let holding = cut_clusters(cut, positions, corners.iter().copied(), |v| {
            locked.push(weld[v as usize]);
        });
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
            holding,
            locked,
            edges,
        }
    }

    /// Whether the group's simplification locks the position whose canonical vertex is
    /// `canonical`: an end of one of its external edges lies there.
    pub fn locks(&self, canonical: u32) -> bool {
        self.locked.binary_search(&canonical).is_ok()
    }

    /// Whether a solve's triangles `indices` over `positions`, its region's vertices at `source`
    /// before it, leave every position of the border a cut made of the mesh, `cut`, where it was:
    /// a lock holds a position only while the solve's target leaves it room, the simplifier merging
    /// two locked positions where nothing else reaches it (`simplify::region::collapse`).
    pub fn holds_cut(
        &self,
        cut: &WordSet<[u32; 3]>,
        (source, positions): (&[f32], &[f32]),
        indices: &[u32],
    ) -> bool {
        self.holding == 0
            || indices.iter().all(|&v| {
                let from = position_key(source, v);
                from == position_key(positions, v) || !cut.contains(&from)
            })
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

/// The clusters a solve of the vertices `corners` name over `positions` needs to keep every
/// position of the border a cut made, `cut`, that they use, each corner lying on it handed to
/// `on`: a triangulation of a border's `b` positions alone holds `b - 2` triangles, so about one
/// triangle a position, at the triangles a cluster of a solve holds (`DAG_CLUSTER_TRIANGLES - 2`).
/// None for none.
pub(super) fn cut_clusters(
    cut: &WordSet<[u32; 3]>,
    positions: &[f32],
    corners: impl IntoIterator<Item = u32>,
    mut on: impl FnMut(u32),
) -> usize {
    if cut.is_empty() {
        return 0;
    }
    let mut used = WordSet::default();
    for v in corners {
        let key = position_key(positions, v);
        if cut.contains(&key) {
            on(v);
            used.insert(key);
        }
    }
    used.len().div_ceil(super::DAG_CLUSTER_TRIANGLES - 2)
}
