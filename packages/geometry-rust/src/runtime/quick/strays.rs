//! How far a coarser level strays from its source (`quick.rs`).
use super::coarse::{named, Coarse, Source};
use trillion3d_math::geometry::triangle::closest_point;
use trillion3d_math::vector::vec3::point;
use trillion3d_math::vector::vecn::distance2;

impl Source<'_> {
    /// The farthest a source vertex lies from the triangles of `coarse` about its cell; a cell left
    /// with none, whose surface is gone from the level, strays by its diagonal. A triangle wider than
    /// a cell strays as far as its corners move: what lies between them is measured by no vertex.
    pub fn strays(&self, coarse: &Coarse) -> f64 {
        self.vertices_stray(coarse)
            .max(self.wide_stray(coarse))
            .sqrt()
    }

    /// `strays`, squared, of the source's vertices.
    fn vertices_stray(&self, coarse: &Coarse) -> f64 {
        let cells = coarse.stands.len();
        // The triangles about each cell, one after the other: where each cell's end.
        let mut ends = vec![0u32; cells + 1];
        for &c in &coarse.cells {
            ends[c as usize + 1] += 1;
        }
        for c in 0..cells {
            ends[c + 1] += ends[c];
        }
        let mut next = ends.clone();
        let mut about = vec![0u32; coarse.cells.len()];
        for (corner, &c) in coarse.cells.iter().enumerate() {
            let at = &mut next[c as usize];
            about[*at as usize] = corner as u32 / 3;
            *at += 1;
        }
        let of = |t: u32| [0, 1, 2].map(|k| coarse.cells[t as usize * 3 + k]);
        let mut farthest = 0.0f64;
        for (v, &cell) in named(&coarse.cell_of) {
            let p = point(self.positions, v);
            let mut nearest = f64::INFINITY;
            for &t in &about[ends[cell as usize] as usize..ends[cell as usize + 1] as usize] {
                let [a, b, c] = of(t).map(|c| self.stand(coarse, c));
                let on = closest_point(p, a, b, c);
                nearest = nearest.min(distance2(p, on));
                // Nearer than what stands: it moves the farthest no more.
                if nearest <= farthest {
                    break;
                }
            }
            if nearest.is_infinite() {
                nearest = coarse.diagonal * coarse.diagonal;
            }
            farthest = farthest.max(nearest);
        }
        farthest
    }

    /// `strays`, squared, of the triangles wider than a cell.
    fn wide_stray(&self, coarse: &Coarse) -> f64 {
        let wide = coarse.diagonal * coarse.diagonal;
        let mut farthest = 0.0f64;
        for t in self.indices.as_chunks::<3>().0 {
            let [a, b, c] = t.map(|v| point(self.positions, v));
            if distance2(a, b).max(distance2(b, c)).max(distance2(c, a)) <= wide {
                continue;
            }
            for (&v, p) in t.iter().zip([a, b, c]) {
                let stand = self.stand(coarse, coarse.cell_of[v as usize]);
                farthest = farthest.max(distance2(p, stand));
            }
        }
        farthest
    }

    fn stand(&self, coarse: &Coarse, cell: u32) -> [f64; 3] {
        point(self.positions, coarse.stands[cell as usize])
    }
}
