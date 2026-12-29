//! One coarser level of a quick cut (`quick.rs`): a grid over the mesh's box, a vertex for each
//! ISLAND of a cell — the vertices of the cell that triangles join inside it.
//!
//! Every island of a cell stands at one place, the source vertex nearest the mean of the cell's
//! vertices: no border opens between two of them. Each keeps attributes of its own: a texture seam,
//! a hard edge or two sheets that meet in a cell never mix theirs. They are those of the island's
//! vertex nearest that place, so a texture laid evenly stays where the source has it.
use crate::dag::Grown;
use trillion3d_math::join::{Join, LeastRoot};
use trillion3d_math::vector::vec3::point;
use trillion3d_math::vector::vecn::distance2;
use trillion3d_page_codec::encode::Attribute;
use trillion3d_page_codec::FLAG_NORMAL;

/// No triangle names the vertex.
pub(super) const NONE: u32 = u32::MAX;

/// The source a coarser level is read from: its triangles, their attributes and its box.
pub(super) struct Source<'a> {
    pub positions: &'a [f32],
    pub indices: &'a [u32],
    pub carried: &'a [&'a Attribute],
    low: [f64; 3],
    side: [f64; 3],
}

/// A coarser level over the vertices of its source.
pub(super) struct Coarse {
    /// The cell of each source vertex (`NONE` where no triangle names it).
    pub cell_of: Vec<u32>,
    /// The source vertex each cell stands at.
    pub stands: Vec<u32>,
    /// The cells of its triangles' corners, and the islands of the same corners.
    pub cells: Vec<u32>,
    islands: Vec<u32>,
    /// The cell of each island, the source vertex it takes its attributes from, and the mean of its
    /// vertices' normals where the source has some.
    cell_of_island: Vec<u32>,
    wears: Vec<u32>,
    normals: Vec<[f64; 3]>,
    /// The diagonal of a cell.
    pub diagonal: f64,
}

impl<'a> Source<'a> {
    pub fn of(positions: &'a [f32], indices: &'a [u32], carried: &'a [&'a Attribute]) -> Self {
        let (low, high) = crate::dag::bounds::cluster_bounds(positions, indices);
        Source {
            positions,
            indices,
            carried,
            low,
            side: [0, 1, 2].map(|k| high[k] - low[k]),
        }
    }

    /// The level whose grid lays `cells` along the longest side; none for a mesh with no extent.
    pub fn coarse(&self, cells: u32) -> Option<Coarse> {
        let size = self.side.into_iter().fold(0.0, f64::max) / f64::from(cells);
        if !(size > 0.0 && size.is_finite()) {
            return None;
        }
        let (cell_of, count) = self.cells(size, cells as usize - 1);
        let at = |v: u32| cell_of[v as usize];
        let mut corners = Vec::new();
        for t in self.indices.as_chunks::<3>().0 {
            let [a, b, c] = t.map(at);
            if a != b && b != c && a != c {
                corners.extend(t);
            }
        }
        let stands = self.stands(&cell_of, count);
        let (island_of, islands) = self.islands(&cell_of);
        let mut level = Coarse {
            cells: corners.iter().map(|&v| at(v)).collect(),
            islands: corners.iter().map(|&v| island_of[v as usize]).collect(),
            cell_of_island: vec![0; islands],
            wears: vec![NONE; islands],
            normals: Vec::new(),
            stands,
            cell_of,
            diagonal: size * 3f64.sqrt(),
        };
        level.wear(self, &island_of);
        Some(level)
    }

    /// The cell each vertex a triangle names lies in, ranked as first met, and how many hold one:
    /// cells of side `size`, `most` the last rank along an axis.
    fn cells(&self, size: f64, most: usize) -> (Vec<u32>, usize) {
        let span = self.side.map(|side| ((side / size) as usize).min(most) + 1);
        let mut slots = vec![NONE; span[0] * span[1] * span[2]];
        let mut cell_of = vec![NONE; self.positions.len() / 3];
        let mut count = 0;
        for &v in self.indices {
            if cell_of[v as usize] != NONE {
                continue;
            }
            let p = point(self.positions, v);
            let [x, y, z] =
                [0, 1, 2].map(|k| (((p[k] - self.low[k]) / size) as usize).min(span[k] - 1));
            let slot = &mut slots[(z * span[1] + y) * span[0] + x];
            if *slot == NONE {
                *slot = count;
                count += 1;
            }
            cell_of[v as usize] = *slot;
        }
        (cell_of, count as usize)
    }

    /// The vertex each of `count` cells stands at: the nearest to the mean of those it holds.
    fn stands(&self, cell_of: &[u32], count: usize) -> Vec<u32> {
        let mut means = vec![[0f64; 4]; count];
        for (v, &cell) in named(cell_of) {
            let p = point(self.positions, v);
            let sum = &mut means[cell as usize];
            (0..3).for_each(|k| sum[k] += p[k]);
            sum[3] += 1.0;
        }
        let means: Vec<[f64; 3]> = (means.iter())
            .map(|&[x, y, z, held]| [x / held, y / held, z / held])
            .collect();
        self.nearest(cell_of, &means)
    }

    /// The vertex of each group of `group_of` nearest the place `places` gives it, the first of
    /// several.
    fn nearest(&self, group_of: &[u32], places: &[[f64; 3]]) -> Vec<u32> {
        let mut nearest = vec![(f64::INFINITY, NONE); places.len()];
        for (v, &group) in named(group_of) {
            let far = distance2(point(self.positions, v), places[group as usize]);
            let held = &mut nearest[group as usize];
            if far < held.0 || held.1 == NONE {
                *held = (far, v);
            }
        }
        nearest.into_iter().map(|(_, v)| v).collect()
    }

    /// The island of each vertex, ranked as first met, and how many there are.
    fn islands(&self, cell_of: &[u32]) -> (Vec<u32>, usize) {
        let mut joined = Join::<LeastRoot>::new(cell_of.len());
        for &[a, b, c] in self.indices.as_chunks::<3>().0 {
            for (a, b) in [(a, b), (b, c), (c, a)] {
                if cell_of[a as usize] == cell_of[b as usize] {
                    joined.unite(a, b);
                }
            }
        }
        let mut island_of = vec![NONE; cell_of.len()];
        let mut count = 0;
        for (v, _) in named(cell_of) {
            // The least id of a group is met first.
            let root = joined.root(v);
            if root == v {
                island_of[v as usize] = count;
                count += 1;
            } else {
                island_of[v as usize] = island_of[root as usize];
            }
        }
        (island_of, count as usize)
    }
}

/// The vertices `group_of` puts in a group, each with it.
pub(super) fn named(group_of: &[u32]) -> impl Iterator<Item = (u32, &u32)> {
    (0..).zip(group_of).filter(|(_, &group)| group != NONE)
}

impl Coarse {
    /// Each island's cell, the vertex it wears and its mean normal, off the vertices of `source`.
    fn wear(&mut self, source: &Source, island_of: &[u32]) {
        for (v, &island) in named(island_of) {
            self.cell_of_island[island as usize] = self.cell_of[v as usize];
        }
        let places: Vec<[f64; 3]> = (self.cell_of_island.iter())
            .map(|&cell| point(source.positions, self.stands[cell as usize]))
            .collect();
        self.wears = source.nearest(island_of, &places);
        let Some(normals) = source.carried.iter().find(|a| a.flag == FLAG_NORMAL) else {
            return;
        };
        self.normals = vec![[0.0; 3]; self.wears.len()];
        for (v, &island) in named(island_of) {
            let normal = point(&normals.values, v);
            let sum = &mut self.normals[island as usize];
            (0..3).for_each(|k| sum[k] += normal[k]);
        }
    }

    /// The islands a triangle names, as first met; those of its corners become ranks among them. A
    /// mesh shaded flat has an island a face, most of them in one cell whole.
    fn drawn(&mut self) -> Vec<u32> {
        let mut ranks = vec![NONE; self.wears.len()];
        let mut drawn = Vec::new();
        for island in &mut self.islands {
            let rank = &mut ranks[*island as usize];
            if *rank == NONE {
                *rank = drawn.len() as u32;
                drawn.push(*island);
            }
            *island = *rank;
        }
        drawn
    }

    /// The level's vertices laid after `grown`'s: its triangles over them.
    pub fn join(mut self, source: &Source, grown: &mut Grown) -> Vec<u32> {
        let base = (grown.positions.len() / 3) as u32;
        let drawn = self.drawn();
        for &island in &drawn {
            let cell = self.cell_of_island[island as usize];
            let v = self.stands[cell as usize] as usize * 3;
            grown.positions.extend(&source.positions[v..v + 3]);
        }
        for (held, own) in grown.carried.iter_mut().zip(source.carried) {
            for island in drawn.iter().map(|&island| island as usize) {
                let worn = &own.values[self.wears[island] as usize * own.width..][..own.width];
                match own.flag {
                    FLAG_NORMAL => held.values.extend(unit(self.normals[island], worn)),
                    _ => held.values.extend(worn),
                }
            }
        }
        let origin = drawn.iter().map(|&island| self.wears[island as usize]);
        grown.origin.extend(origin);
        self.islands.into_iter().map(|c| c + base).collect()
    }
}

/// `sum` made unit; `worn` where the normals it sums cancel out.
fn unit(sum: [f64; 3], worn: &[f32]) -> [f32; 3] {
    let length = distance2(sum, [0.0; 3]).sqrt();
    if length > 1e-6 {
        sum.map(|x| (x / length) as f32)
    } else {
        [worn[0], worn[1], worn[2]]
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A sheet of `n` quads a side, no corner shared, each face an island of its own: a level holds
    /// the vertices it draws, not those of every face of the sheet.
    #[test]
    fn a_level_holds_the_vertices_its_triangles_name() {
        let n = 96;
        let corners = [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]];
        let positions: Vec<f32> = (0..n * n)
            .flat_map(|q| corners.map(|[x, y]| [(q % n + x) as f32, (q / n + y) as f32, 0.0]))
            .flatten()
            .collect();
        let indices: Vec<u32> = (0..positions.len() as u32 / 3).collect();
        let source = Source::of(&positions, &indices, &[]);
        let level = source.coarse(12).expect("a level");
        let mut grown = Grown {
            positions: Vec::new(),
            carried: Vec::new(),
            origin: Vec::new(),
        };
        let drawn = level.join(&source, &mut grown);
        assert!(!drawn.is_empty());
        assert!(grown.origin.len() <= drawn.len());
        assert_eq!(grown.positions.len(), grown.origin.len() * 3);
        assert!(drawn.iter().all(|&v| (v as usize) < grown.origin.len()));
    }
}
