//! The border a cut made of a mesh (`cut_border`): the open edges lying on the faces of its box, of
//! its pieces' and of the cell it stands for, that every group of every level of its DAG locks as
//! its own (`Border::of`).
use trillion3d_math::geometry::aabb::extend_aabb_f32;
use trillion3d_page_codec::edges::position_key;
use trillion3d_page_codec::hash::{word_map, WordMap, WordSet};

/// How near a face of its box a position lies on it, in parts of the box's largest side: a
/// millimetre over a kilometre, past the rounding a transform leaves on a straight cut.
const ON_FACE: f32 = 1e-6;

/// How deep across a face the box must be for the face to be a cut, in parts of the largest side
/// of the mesh's box: a tile, a block, a wall's end are cut along their faces; a ribbon's long
/// sides are only where it ends, thin; an object far smaller than the mesh it is merged into — a
/// bush, a stone beside a tile — none.
const DEEP: f32 = 1.0 / 8.0;

/// The box of the cell a merged mesh stands for, its low corner then its high one: the faces two
/// cells' meshes meet along (`DagSettings::cell`).
pub type CellBox = ([f32; 3], [f32; 3]);

/// The faces of a box a position may lie on: its corners, how near one counts (`ON_FACE` of its
/// largest side) and, per axis, whether it is `DEEP` across it.
struct Faces {
    low: [f32; 3],
    high: [f32; 3],
    near: f32,
    deep: [bool; 3],
}

/// The largest side of the box from `low` to `high`.
fn largest((low, high): ([f32; 3], [f32; 3])) -> f32 {
    (0..3)
        .map(|axis| high[axis] - low[axis])
        .fold(0.0, f32::max)
}

impl Faces {
    /// The faces of the box from `low` to `high`, deep across `DEEP` of `side`: the largest side
    /// of the mesh's box, which holds it.
    fn of_box((low, high): ([f32; 3], [f32; 3]), side: f32) -> Self {
        let deep = std::array::from_fn(|axis| high[axis] - low[axis] >= side * DEEP);
        let near = largest((low, high)) * ON_FACE;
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
/// draw them — that lies on a face of the box around the mesh or around the triangles of its piece
/// (`pieces`, one per triangle: an object a merged mesh places; none, the whole mesh one piece),
/// the box at least `DEEP` across it of the mesh's largest side, or on a face of the cell the mesh
/// stands for (`cell`: a merged actor's, its cell's box on its grid, every face it bounds; none for
/// any other mesh) — within `ON_FACE` of the mesh's largest side —, while its triangle leaves that
/// face, the surface meeting the face across. So a tile or a chunk cut out of a larger surface
/// along its box ends where its neighbour begins, and both keep that line whatever each is
/// simplified to — the objects merged beside it, a tree reaching past it, leave its box as it is:
/// a border each simplified apart opened a crack between them, the sky seen through it —; a cell's
/// merged actor keeps the line it meets its neighbour's along, its cell's face, however small the
/// tiles along it are beside the mesh, whatever reaches past it; and the objects far smaller than
/// the mesh they are merged into, a bush's cards, a tree's leaves, hold none on their own box,
/// where a thousand of them merged would each keep its outer cards at every level, the coarsest
/// drawing them all — inside its cell, a card lies on none of its faces. An edge whose triangle
/// lies in the face counts where that triangle meets one of its piece leaving the face along an
/// edge — a fold a simplification laid on the cut, as a fallback's region or a merged actor's mesh
/// holds —; a sheet lying in the face apart from it — a pane on the facade a box closes — is none,
/// nor a ribbon's long sides, nor an edge whose ends lie within `ON_FACE` of each other — a
/// sphere's pole drawn by copies a rounding apart —, nor any edge inside the box — a card, a leaf
/// —, nor one two pieces run: every other open border stays free, as the reference leaves it.
pub fn cut_border(
    positions: &[f32],
    indices: &[u32],
    (pieces, cell): (&[u32], Option<CellBox>),
) -> WordSet<[u32; 3]> {
    let keys: Vec<[[u32; 3]; 3]> = (indices.as_chunks::<3>().0.iter())
        .map(|t| t.map(|v| position_key(positions, v)))
        .collect();
    let boxes = Boxes::of(&keys, pieces, cell);
    let faces = |t: usize, key: [u32; 3]| boxes.on(t, point(key));
    // Per triangle, the faces of its piece's box, of the mesh's and of its cell's its three corners
    // lie on, and those it leaves: a corner on, another off.
    let (flat, leaves): (Vec<u32>, Vec<u32>) = (keys.iter().enumerate())
        .map(|(t, corners)| {
            let [a, b, c] = corners.map(|key| faces(t, key));
            (a & b & c, (a | b | c) & !(a & b & c))
        })
        .unzip();
    // A closed surface runs about three edges for two triangles, each edge by two of them.
    let runs = edge_runs(&keys, indices.len() / 2);
    let attached = attached(&runs, (&flat, &leaves), pieces);
    let mut cut = WordSet::default();
    for (&(from, to), &(count, [t, _])) in &runs {
        if count != 1 || from == to {
            continue;
        }
        let (t, a, b) = (t as usize, point(from), point(to));
        // Ends within a rounding of each other — a pole's copies — make no edge.
        let near = boxes.own(t).near;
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

/// The boxes the border a cut made is read on: around the triangles of each of the mesh's
/// `pieces` (`piece_of`), around the whole mesh and the cell it stands for, if any.
struct Boxes<'a> {
    pieces: &'a [u32],
    own: Vec<Faces>,
    mesh: Faces,
    cell: Option<Faces>,
}

impl<'a> Boxes<'a> {
    /// The boxes of the triangles whose corners lie at the positions `keys`, each in its piece, and
    /// the faces of `cell`, every one it bounds, a position on one within the mesh's `near`.
    fn of(keys: &[[[u32; 3]; 3]], pieces: &'a [u32], cell: Option<CellBox>) -> Self {
        let empty = ([f32::INFINITY; 3], [f32::NEG_INFINITY; 3]);
        let count = pieces.iter().max().map_or(1, |&p| p as usize + 1);
        let (mut extents, mut whole) = (vec![empty; count], empty);
        for (t, triangle) in keys.iter().enumerate() {
            let (low, high) = &mut extents[piece_of(pieces, t)];
            for &key in triangle {
                extend_aabb_f32(low, high, point(key));
                extend_aabb_f32(&mut whole.0, &mut whole.1, point(key));
            }
        }
        let side = largest(whole);
        let own = (extents.into_iter()).map(|e| Faces::of_box(e, side));
        let mesh = Faces::of_box(whole, side);
        let cell = cell.map(|(low, high)| Faces {
            low,
            high,
            near: mesh.near,
            deep: [true; 3],
        });
        Self {
            pieces,
            own: own.collect(),
            mesh,
            cell,
        }
    }

    /// The faces of the box around the piece of the triangle `t`.
    fn own(&self, t: usize) -> &Faces {
        &self.own[piece_of(self.pieces, t)]
    }

    /// The faces `p`, a corner of the triangle `t`, lies on: of its piece's box, then of the
    /// mesh's, then of its cell's, six bits each (`Faces::on`).
    fn on(&self, t: usize, p: [f32; 3]) -> u32 {
        let cell = self.cell.as_ref().map_or(0, |cell| cell.on(p));
        u32::from(self.own(t).on(p)) | u32::from(self.mesh.on(p)) << 6 | u32::from(cell) << 12
    }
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
fn attached(runs: &Runs, (flat, leaves): (&[u32], &[u32]), pieces: &[u32]) -> Vec<u32> {
    let mut attached = vec![0u32; flat.len()];
    for &(count, [t, u]) in runs.values() {
        let (t, u) = (t as usize, u as usize);
        if count == 2 && piece_of(pieces, t) == piece_of(pieces, u) {
            attached[t] |= flat[t] & leaves[u];
            attached[u] |= flat[u] & leaves[t];
        }
    }
    attached
}
