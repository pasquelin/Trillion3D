//! The uniform grid a side of the measure is queried through: each triangle listed in the cells it
//! crosses, sorted flat by cell, with the box of what it can answer; a query widens ring by ring
//! until no nearer cell can remain, passing over a triangle whose box lies farther than the nearest
//! found.
use super::P;
use rayon::prelude::*;
use trillion3d_math::geometry::aabb::{aabb_of, longest_side};
use trillion3d_math::geometry::triangle::closest_point;
use trillion3d_math::sequence::rows::deal;
use trillion3d_math::vector::vec3::{cross, point};
use trillion3d_math::vector::vecn::{dot, squared_length, sub};

/// Rings a query widens by before it reads every triangle instead.
const RINGS: i64 = 16;
/// How much of its longest edge a triangle's box grows by.
const BOX_GROWTH: f64 = 1e-3;
/// The least squared cross product a triangle's box holds for, over the squares of its longest
/// edge and of how far from it a query reads it.
const WHOLE_CROSS: f64 = 1e-11;

/// Squared distance from `p` to triangle `abc` (closest point, found by testing the vertex, edge and face Voronoi regions in turn).
fn triangle_distance2(p: P, a: P, b: P, c: P) -> f64 {
    let d = sub(p, closest_point(p, a, b, c));
    dot(d, d)
}

/// The box of where `closest_point` may place a query on a triangle.
struct ReachBox {
    low: [f32; 3],
    high: [f32; 3],
}

impl ReachBox {
    /// Whether the box lies farther from `p` than the squared distance `best`, an axis often
    /// telling alone; not where `p` is not a number.
    fn farther(&self, p: P, best: f64) -> bool {
        let mut sum = 0.0;
        for (k, &at) in p.iter().enumerate() {
            let off = (f64::from(self.low[k]) - at).max(at - f64::from(self.high[k]));
            if off > 0.0 {
                sum += off * off;
                if sum > best {
                    return true;
                }
            }
        }
        false
    }

    /// The box of triangle `[a, b, c]`, read within `cell * RINGS` or so: past `closest_point`'s
    /// rounding, its face's weights stay within `BOX_GROWTH` of the triangle as long as its
    /// squared cross product stands above the rounding of a product of two dot products, `1e-14`
    /// of the squares of its edge and of its distance. On a thinner triangle they may land
    /// anywhere on its line: its box is all of space, and it is never passed over.
    fn of([a, b, c]: [P; 3], cell: f64) -> Self {
        let (ab, ac, bc) = (sub(b, a), sub(c, a), sub(c, b));
        let edge2 = [ab, ac, bc]
            .map(squared_length)
            .into_iter()
            .fold(0.0, f64::max);
        let edge = edge2.sqrt();
        let reach = 2.0 * (RINGS + 1) as f64 * cell + edge;
        if squared_length(cross(ab, ac)) <= WHOLE_CROSS * edge2 * reach * reach {
            return Self {
                low: [f32::NEG_INFINITY; 3],
                high: [f32::INFINITY; 3],
            };
        }
        let grown = BOX_GROWTH * edge;
        let (low, high) = aabb_of([a, b, c]);
        Self {
            low: low.map(|v| ((v - grown) as f32).next_down()),
            high: high.map(|v| ((v + grown) as f32).next_up()),
        }
    }
}

pub(super) struct Grid<'a> {
    pub(super) pos: &'a [f32],
    pub(super) triangles: &'a [u32],
    origin: P,
    cell: f64,
    /// The least and greatest keys of the binned cells: no cell outside holds a triangle.
    keys: [[i64; 3]; 2],
    /// Per `(x, y)` within the keys, where its cells start in `cells`; then where the last ends.
    rows: Vec<u32>,
    /// The binned cells, row after row, each row's along `z`: its `z` and where its triangles
    /// start in `listed`; then one more, where the last cell's end.
    cells: Vec<(i32, u32)>,
    /// The triangles of each cell, in order.
    listed: Vec<u32>,
    /// Per triangle, its box.
    boxes: Vec<ReachBox>,
}

impl<'a> Grid<'a> {
    pub(super) fn new(pos: &'a [f32], triangles: &'a [u32]) -> Self {
        let binned = triangles.as_chunks::<3>().0;
        let corners = binned.iter().flat_map(|tri| tri.map(|i| point(pos, i)));
        let (min, max) = aabb_of(corners);
        let extent = longest_side(min, max).max(1e-9);
        // About one triangle per cell along a surface: the cube root is wrong for a surface, the
        // square root of the count per face is right.
        let count = (triangles.len() / 3).max(1) as f64;
        let cell = extent / count.sqrt().max(1.0);
        // Each triangle in the cells it crosses, not in every cell of its box: a large tilted
        // triangle among small ones would otherwise take a cube of cells.
        let found: Vec<([i32; 3], u32)> = (binned.par_iter().enumerate())
            .fold(Vec::new, |mut found, (t, tri)| {
                let corners = tri.map(|i| sub(point(pos, i), min));
                crate::voxel::triangle_cells(corners, cell, None, |c| found.push((c, t as u32)));
                found
            })
            .reduce(Vec::new, |mut all, mut more| {
                all.append(&mut more);
                all
            });
        let mut keys = [[i64::MAX; 3], [i64::MIN; 3]];
        for (c, _) in &found {
            keys = [
                [0, 1, 2].map(|k| keys[0][k].min(i64::from(c[k]))),
                [0, 1, 2].map(|k| keys[1][k].max(i64::from(c[k]))),
            ];
        }
        let mut grid = Self {
            pos,
            triangles,
            origin: min,
            cell,
            keys,
            rows: Vec::new(),
            cells: Vec::new(),
            listed: Vec::new(),
            boxes: (binned.par_iter())
                .map(|tri| ReachBox::of(tri.map(|i| point(pos, i)), cell))
                .collect(),
        };
        grid.lay(found);
        grid
    }
    /// Lays the rows and cells of `found`, each cell a triangle crosses: dealt to their rows, each
    /// row then sorted by `z` and triangle, as one word.
    fn lay(&mut self, found: Vec<([i32; 3], u32)>) {
        let [least, most] = self.keys;
        let rows = match found.is_empty() {
            true => 0,
            false => self.row(most[0], most[1]) + 1,
        };
        let (ends, mut words) = deal(
            rows,
            found.iter().map(|(c, t)| {
                let word = ((i64::from(c[2]) - least[2]) as u64) << 32 | u64::from(*t);
                (self.row(i64::from(c[0]), i64::from(c[1])), word)
            }),
        );
        self.rows = vec![0; rows + 1];
        for row in 0..rows {
            self.rows[row] = self.cells.len() as u32;
            let start = ends[row];
            let laid = &mut words[start as usize..ends[row + 1] as usize];
            laid.sort_unstable();
            for (at, word) in laid.iter().enumerate() {
                if at == 0 || laid[at - 1] >> 32 != word >> 32 {
                    let z = (word >> 32) as i64 + least[2];
                    self.cells.push((z as i32, start + at as u32));
                }
            }
        }
        self.rows[rows] = self.cells.len() as u32;
        self.cells.push((i32::MAX, found.len() as u32));
        self.listed = words.iter().map(|&word| word as u32).collect();
    }
    /// The rank of the row at `(x, y)` within the keys.
    fn row(&self, x: i64, y: i64) -> usize {
        let across = (self.keys[1][1] - self.keys[0][1] + 1) as usize;
        (x - self.keys[0][0]) as usize * across + (y - self.keys[0][1]) as usize
    }
    pub(super) fn brute(&self, p: P) -> f64 {
        (self.triangles.as_chunks::<3>().0.iter())
            .map(|tri| {
                let [a, b, c] = [0, 1, 2].map(|k| point(self.pos, tri[k]));
                triangle_distance2(p, a, b, c)
            })
            .fold(f64::MAX, f64::min)
            .sqrt()
    }
    /// Distance from `p` to the nearest triangle: rings until the ring is farther or one is within
    /// `floor`. A triangle whose box is farther than the nearest found is passed over: it would
    /// not lower it.
    pub(super) fn nearest(&self, p: P, floor: f64) -> f64 {
        let centre = [0, 1, 2].map(|k| ((p[k] - self.origin[k]) / self.cell).floor() as i64);
        let [least, most] = self.keys;
        let mut best = f64::MAX;
        for ring in 0i64.. {
            if ring > 0 && ((ring - 1) as f64 * self.cell).powi(2) > best {
                break;
            }
            // Far from every cell (an outlier): every triangle, once, rather than rings of nothing.
            if ring > RINGS {
                return self.brute(p);
            }
            // The ring's cells within the binned keys: a whole row along `z` where `x` or `y` lies
            // on the ring, its two ends elsewhere.
            let (low, high) = (centre.map(|c| c - ring), centre.map(|c| c + ring));
            for x in low[0].max(least[0])..=high[0].min(most[0]) {
                for y in low[1].max(least[1])..=high[1].min(most[1]) {
                    let whole = x == low[0] || x == high[0] || y == low[1] || y == high[1];
                    let row = self.row(x, y);
                    let (from, to) = (self.rows[row] as usize, self.rows[row + 1] as usize);
                    let first = self.cells[from..to].partition_point(|c| i64::from(c.0) < low[2]);
                    for here in from + first..to {
                        let (z, start) = self.cells[here];
                        let z = i64::from(z);
                        if z > high[2] {
                            break;
                        }
                        if !(whole || z == low[2] || z == high[2]) {
                            continue;
                        }
                        let end = self.cells[here + 1].1 as usize;
                        for &t in &self.listed[start as usize..end] {
                            let t = t as usize;
                            if self.boxes[t].farther(p, best) {
                                continue;
                            }
                            let tri = &self.triangles[t * 3..t * 3 + 3];
                            let [a, b, c] = [0, 1, 2].map(|k| point(self.pos, tri[k]));
                            best = best.min(triangle_distance2(p, a, b, c));
                            // A negative floor squares positive: it never stops a sample.
                            if floor >= 0.0 && best <= floor * floor {
                                return best.sqrt();
                            }
                        }
                    }
                }
            }
        }
        best.sqrt()
    }
}

#[cfg(test)]
mod tests;
