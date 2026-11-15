//! The border of a group's simplification: its children's external edges (`clusters.rs`) less
//! those another of its children runs, the positions their ends lock, and the count each takes
//! back when a solve leaves it end to end as it was. Beside it, the border a cut made of the whole
//! mesh (`cut_border`), which every group of every level locks as its own, and the clusters a
//! solve needs to hold it (`cut_clusters`).
use trillion3d_math::geometry::aabb::extend_aabb_f32;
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

/// How near a face of its box a position lies on it, in parts of the box's largest side: a
/// millimetre over a kilometre, past the rounding a transform leaves on a straight cut.
const ON_FACE: f32 = 1e-6;

/// How deep across a face the box must be for the face to be a cut, in parts of its largest side:
/// a tile, a block, a wall's end are cut along their faces; a ribbon's long sides are only where it
/// ends, thin.
const DEEP: f32 = 1.0 / 8.0;

/// The faces of a box a position may lie on: its corners, how near one counts (`ON_FACE` of its
/// largest side) and, per axis, whether it is `DEEP` across it.
struct Faces {
    low: [f32; 3],
    high: [f32; 3],
    near: f32,
    deep: [bool; 3],
}

impl Faces {
    /// The faces of the box from `low` to `high`.
    fn of_box((low, high): ([f32; 3], [f32; 3])) -> Self {
        let side = (0..3)
            .map(|axis| high[axis] - low[axis])
            .fold(0.0, f32::max);
        let deep = std::array::from_fn(|axis| high[axis] - low[axis] >= side * DEEP);
        let near = side * ON_FACE;
        Self {
            low,
            high,
            near,
            deep,
        }
    }

    /// The faces `p` lies on, a bit each: the low face of an axis, then its high one.
    fn on(&self, p: [f32; 3]) -> u8 {
        (0..3)
            .filter(|&axis| self.deep[axis])
            .fold(0u8, |bits, axis| {
                let on = |face: f32| u8::from((p[axis] - face).abs() <= self.near);
                bits | on(self.low[axis]) << (2 * axis) | on(self.high[axis]) << (2 * axis + 1)
            })
    }
}

/// The positions of the border a cut made of the surface of the triangles `indices` over
/// `positions`: the ends of each edge one triangle alone runs — its positions one whatever copies
/// draw them — that lies on a face of the box around the triangles of its piece (`pieces`, one per
/// triangle: an object a merged mesh places; none, the whole mesh one piece; within `ON_FACE`)
/// while its triangle leaves that face, the surface meeting the face across, the box at least
/// `DEEP` across it. So a tile or a chunk cut out of a larger surface along its box ends where its
/// neighbour begins, and both keep that line whatever each is simplified to — the objects merged
/// beside it, a tree reaching past it, leave its box as it is: a border each simplified apart
/// opened a crack between them, the sky seen through it. An edge whose triangle lies in the face
/// counts where that triangle meets one of its piece leaving the face along an edge — a fold a
/// simplification laid on the cut, as a fallback's region or a merged actor's mesh holds —; a sheet
/// lying in the face apart from it — a pane on the facade a box closes — is none, nor a ribbon's
/// long sides, nor an edge whose ends lie within `ON_FACE` of each other — a sphere's pole drawn by
/// copies a rounding apart —, nor any edge inside the box — a card, a leaf —, nor one two pieces
/// run: every other open border stays free, as the reference leaves it.
pub fn cut_border(positions: &[f32], indices: &[u32], pieces: &[u32]) -> WordSet<[u32; 3]> {
    let keys: Vec<[[u32; 3]; 3]> = (indices.as_chunks::<3>().0.iter())
        .map(|t| t.map(|v| position_key(positions, v)))
        .collect();
    let piece = |t: usize| piece_of(pieces, t);
    let boxes = piece_faces(&keys, pieces);
    let faces = |t: usize, key: [u32; 3]| boxes[piece(t)].on(point(key));
    // Per triangle, the faces of its piece's box its three corners lie on, and those it leaves: a
    // corner on, another off.
    let (flat, leaves): (Vec<u8>, Vec<u8>) = (keys.iter().enumerate())
        .map(|(t, corners)| {
            let [a, b, c] = corners.map(|key| faces(t, key));
            (a & b & c, (a | b | c) & !(a & b & c))
        })
        .unzip();
    let runs = edge_runs(&keys, indices.len());
    let attached = attached(&runs, (&flat, &leaves), pieces);
    let mut cut = WordSet::default();
    for (&(from, to), &(count, [t, _])) in &runs {
        if count != 1 || from == to {
            continue;
        }
        let (t, a, b) = (t as usize, point(from), point(to));
        // Ends within a rounding of each other — a pole's copies — make no edge.
        let near = boxes[piece(t)].near;
        if (0..3).all(|axis| (a[axis] - b[axis]).abs() <= near) {
            continue;
        }
        // An open edge on a face, its triangle leaving it or lying in it against one that does.
        if faces(t, from) & faces(t, to) & (leaves[t] | attached[t]) != 0 {
            cut.insert(from);
            cut.insert(to);
        }
    }
    cut
}

/// The point whose bits are `key`.
fn point(key: [u32; 3]) -> [f32; 3] {
    key.map(f32::from_bits)
}

/// The piece of the triangle `t` (`pieces`, one per triangle; none, the whole mesh one piece).
fn piece_of(pieces: &[u32], t: usize) -> usize {
    pieces.get(t).map_or(0, |&p| p as usize)
}

/// The faces of the box around the triangles of each piece (`piece_of`), whose corners lie at the
/// positions `keys`.
fn piece_faces(keys: &[[[u32; 3]; 3]], pieces: &[u32]) -> Vec<Faces> {
    let count = pieces.iter().max().map_or(1, |&p| p as usize + 1);
    let mut extents = vec![([f32::INFINITY; 3], [f32::NEG_INFINITY; 3]); count];
    for (t, triangle) in keys.iter().enumerate() {
        let (low, high) = &mut extents[piece_of(pieces, t)];
        for &key in triangle {
            extend_aabb_f32(low, high, point(key));
        }
    }
    extents.into_iter().map(Faces::of_box).collect()
}

/// Per edge, both ways one, the triangles that run it: how many, and the first two.
type Runs = WordMap<([u32; 3], [u32; 3]), (u32, [u32; 2])>;

/// The edges of the triangles whose corners lie at the positions `keys` (`Runs`), the map made for
/// `capacity` of them.
fn edge_runs(keys: &[[[u32; 3]; 3]], capacity: usize) -> Runs {
    let mut runs: Runs = word_map(capacity);
    for (t, corners) in keys.iter().enumerate() {
        for k in 0..3 {
            let (from, to) = (corners[k], corners[(k + 1) % 3]);
            let run = runs
                .entry((from.min(to), from.max(to)))
                .or_insert((0, [t as u32; 2]));
            if run.0 < 2 {
                run.1[run.0 as usize] = t as u32;
            }
            run.0 += 1;
        }
    }
    runs
}

/// Per triangle lying in a face (`flat`, per triangle the faces it lies in), those faces it meets a
/// triangle of its piece leaving (`leaves`) along an edge (`runs`): a fold a simplification laid on
/// the cut, still the surface that meets it, never a pane apart.
fn attached(runs: &Runs, (flat, leaves): (&[u8], &[u8]), pieces: &[u32]) -> Vec<u8> {
    let mut attached = vec![0u8; flat.len()];
    for &(count, [t, u]) in runs.values() {
        let (t, u) = (t as usize, u as usize);
        if count == 2 && piece_of(pieces, t) == piece_of(pieces, u) {
            attached[t] |= flat[t] & leaves[u];
            attached[u] |= flat[u] & leaves[t];
        }
    }
    attached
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
