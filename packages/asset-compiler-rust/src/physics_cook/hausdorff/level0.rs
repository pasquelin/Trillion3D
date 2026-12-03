//! THE sampled Hausdorff distance between a fixed set of triangles — a primitive's level 0 — and a
//! cut: the fixed side's grid and samples are built once and kept for every cut measured against it, the cut's
//! grid is built while its own side runs on the compiler's pool, and the first side found raises
//! the floor of the second, so a sample under it is never measured exactly. Each side and their
//! maximum are the serial measure's, bit for bit.
use super::bounded::{distinct_samples, one_sided_samples, raised};
use super::{one_sided, Grid, P};

pub(crate) struct Level0<'a> {
    grid: Grid<'a>,
    /// The samples of level 0 (`distinct_samples`), taken once.
    samples: Vec<P>,
}

impl<'a> Level0<'a> {
    pub(crate) fn new(pos: &'a [f32], triangles: &'a [u32]) -> Self {
        Self {
            grid: Grid::new(pos, triangles),
            samples: distinct_samples(pos, triangles),
        }
    }

    /// The distance from level 0 to `cut` when it is `limit` or less, none else: a search only keeps a cut that
    /// holds, so one that fails stops at the first sample that shows it, the cut's grid built only
    /// for a cut whose own side held.
    pub(crate) fn distance_within(&self, cut: &[u32], limit: f64) -> Option<f64> {
        let level0 = &self.grid;
        let measured = if level0.triangles.is_empty() || cut.is_empty() {
            raised(0.0, 0.0)
        } else {
            let samples = distinct_samples(level0.pos, cut);
            let floor = one_sided_samples(&samples, level0, 0.0, limit);
            if floor > limit {
                return None;
            }
            let grid_cut = Grid::new(level0.pos, cut);
            raised(
                floor,
                one_sided_samples(&self.samples, &grid_cut, floor, limit),
            )
        };
        (measured <= limit).then_some(measured)
    }

    /// `floor.max(distance(level 0, cut))`, a zero as `+0`; the floor raised to `0` when either
    /// side is empty. A search passes `0.0`.
    pub(crate) fn distance(&self, cut: &[u32], floor: f64) -> f64 {
        let level0 = &self.grid;
        if level0.triangles.is_empty() || cut.is_empty() {
            return raised(floor, 0.0);
        }
        let (to_level0, grid_cut) = rayon::join(
            || one_sided(level0.pos, cut, level0, floor),
            || Grid::new(level0.pos, cut),
        );
        let floor = floor.max(to_level0);
        raised(
            floor,
            one_sided_samples(&self.samples, &grid_cut, floor, f64::INFINITY),
        )
    }
}
