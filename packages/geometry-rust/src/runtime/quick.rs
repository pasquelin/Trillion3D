//! THE QUICK CUT OF A LARGE MESH: what a page shows of it while its own cut, which simplifies it
//! group by group for seconds, is on its way. Level 0 is the source, every triangle of it; each
//! level above lays a grid over the mesh's box and makes one vertex of the vertices a cell holds
//! (`Coarse`), read from the source at once — a pass over its triangles, no solve.
//!
//! A level is one group: the whole mesh changes level at once, as no border between two cells is
//! held in place. Its error is measured (`strays`): the farthest a source vertex lies from the
//! level's triangles about its cell. So the cut picks, under the same pixel error, a level that
//! strays no farther than the mesh's own would: taken over by it, nothing moves on screen.
//!
//! Cost: O(vertices + triangles) a level, `GRIDS` levels at most.
use super::{cluster_spread, paged, Cut, Drawn, CAPS};
use crate::dag::{DagAttributes, DagBuild, DagCluster, DagGroup, Grown};
use crate::Result;
use trillion3d_math::geometry::triangle::closest_point;
use trillion3d_math::vector::vec3::point;
use trillion3d_math::vector::vecn::distance2;
use trillion3d_page_codec::balls::points_ball;
use trillion3d_page_codec::encode::Attribute;
use trillion3d_page_codec::FLAG_NORMAL;

/// Cells along the longest side of the mesh's box, a coarser level each.
const GRIDS: [u32; 4] = [96, 48, 24, 12];
/// A level is kept where it draws at most the triangles of the one below over this.
const FEWER: usize = 2;
/// No source corner starts a coarser cluster.
const NO_RANK: u32 = u32::MAX;

/// The quick cut of a static surface drawn in no order of its own.
pub(super) fn cut_quick(drawn: &Drawn, carried: &[&Attribute]) -> Result<Cut> {
    let source = Source::of(drawn, carried);
    let mut made = DagBuild {
        clusters: Vec::new(),
        groups: Vec::new(),
        tallies: Vec::new(),
        stalls: Vec::new(),
        grown: None,
        indices: drawn.indices.to_vec(),
        triangle_source: Vec::new(),
    };
    let mut grown = Grown {
        positions: drawn.positions.to_vec(),
        carried: carried.iter().map(|&a| a.clone()).collect(),
        origin: (0..(drawn.positions.len() / 3) as u32).collect(),
    };
    lay(&mut made, drawn.positions, drawn.indices, None);
    let ball = points_ball(drawn.positions, drawn.indices);
    let (mut held, mut error) = (drawn.indices.len(), 0.0f64);
    for cells in GRIDS {
        let Some(coarse) = source.coarse(cells) else {
            break;
        };
        if coarse.indices.is_empty() {
            break;
        }
        if coarse.indices.len() * FEWER > held {
            continue;
        }
        held = coarse.indices.len();
        // A level never strays less than the one below, or the two would draw at once.
        error = error.max(source.strays(&coarse)).max(f64::MIN_POSITIVE);
        let indices = coarse.join(&mut grown);
        lay(&mut made, &grown.positions, &indices, Some((error, ball)));
    }
    if !made.groups.is_empty() {
        made.grown = Some(grown);
    }
    let attributes = DagAttributes { carried };
    paged(made, (drawn.positions, attributes), drawn.deformation, true)
}

/// The clusters of a level's `indices` over `positions`, laid after those `built` holds; for a
/// coarser level, the outputs of the one group, of the error and ball of `above`, that replaces
/// every cluster of the level below.
fn lay(built: &mut DagBuild, positions: &[f32], indices: &[u32], above: Option<(f64, [f64; 4])>) {
    let clustered = cluster_spread(positions, indices, CAPS);
    let first = built.clusters.len();
    let mut from = 0;
    for to in clustered.ends {
        let corners = clustered.indices[from..to].to_vec();
        let sphere = points_ball(positions, &corners);
        let rank = above.map_or((from / 3) as u32, |_| NO_RANK);
        (built.clusters).push(DagCluster::leaf(corners, 0.0, sphere, rank));
        from = to;
    }
    let Some((error, sphere)) = above else {
        return;
    };
    let group = built.groups.len();
    let level = built.clusters[first - 1].level;
    let below = (0..first).filter(|&c| built.clusters[c].level == level);
    let children: Vec<usize> = below.collect();
    for &child in &children {
        let cluster = &mut built.clusters[child];
        cluster.group = Some(group);
        cluster.parent_error = error;
        cluster.parent_sphere = sphere;
    }
    let outputs: Vec<usize> = (first..built.clusters.len()).collect();
    for cluster in &mut built.clusters[first..] {
        cluster.level = level + 1;
        cluster.lod_error = error;
        cluster.sphere = sphere;
        cluster.parent_sphere = sphere;
        cluster.source = Some(group);
    }
    built.groups.push(DagGroup {
        level,
        error,
        sphere,
        children,
        outputs,
    });
}

/// The source a coarser level is read from: its triangles, their attributes and its box.
struct Source<'a> {
    positions: &'a [f32],
    indices: &'a [u32],
    carried: &'a [&'a Attribute],
    low: [f64; 3],
    side: [f64; 3],
}

/// A coarser level: the cell of each source vertex (`NO_CELL` where no triangle names it), the
/// source vertex each cell met first, each cell's position and attributes, its triangles' cells.
struct Coarse {
    cell_of: Vec<u32>,
    positions: Vec<f32>,
    carried: Vec<Attribute>,
    first: Vec<u32>,
    indices: Vec<u32>,
    /// The diagonal of a cell.
    diagonal: f64,
}

const NO_CELL: u32 = u32::MAX;

impl<'a> Source<'a> {
    fn of(drawn: &'a Drawn, carried: &'a [&'a Attribute]) -> Self {
        let (low, high) = crate::dag::bounds::cluster_bounds(drawn.positions, drawn.indices);
        Source {
            positions: drawn.positions,
            indices: drawn.indices,
            carried,
            low,
            side: [0, 1, 2].map(|k| high[k] - low[k]),
        }
    }

    /// The level whose grid lays `cells` along the longest side; none for a mesh with no extent.
    fn coarse(&self, cells: u32) -> Option<Coarse> {
        let size = self.side.into_iter().fold(0.0, f64::max) / f64::from(cells);
        if !(size > 0.0 && size.is_finite()) {
            return None;
        }
        let most = cells as usize - 1;
        let span = self.side.map(|side| ((side / size) as usize).min(most) + 1);
        let mut slots = vec![NO_CELL; span[0] * span[1] * span[2]];
        let mut cell_of = vec![NO_CELL; self.positions.len() / 3];
        let mut first = Vec::new();
        for &v in self.indices {
            if cell_of[v as usize] != NO_CELL {
                continue;
            }
            let p = point(self.positions, v);
            let [x, y, z] =
                [0, 1, 2].map(|k| (((p[k] - self.low[k]) / size) as usize).min(span[k] - 1));
            let slot = &mut slots[(z * span[1] + y) * span[0] + x];
            if *slot == NO_CELL {
                *slot = first.len() as u32;
                first.push(v);
            }
            cell_of[v as usize] = *slot;
        }
        let mut indices = Vec::new();
        for t in self.indices.as_chunks::<3>().0 {
            let [a, b, c] = [t[0], t[1], t[2]].map(|v| cell_of[v as usize]);
            if a != b && b != c && a != c {
                indices.extend([a, b, c]);
            }
        }
        let positions = means(self.positions, 3, &cell_of, first.len());
        let carried = (self.carried.iter())
            .map(|a| Attribute {
                flag: a.flag,
                width: a.width,
                values: if a.flag == FLAG_NORMAL {
                    self.normals(a, &cell_of, &first)
                } else {
                    // The value of one of its vertices: a mean of two islands of a chart is on
                    // neither.
                    (first.iter())
                        .flat_map(|&v| &a.values[v as usize * a.width..][..a.width])
                        .copied()
                        .collect()
                },
            })
            .collect();
        Some(Coarse {
            cell_of,
            positions,
            carried,
            first,
            indices,
            diagonal: size * 3f64.sqrt(),
        })
    }

    /// Each cell's normal: the mean of its vertices', its first's where they cancel out.
    fn normals(&self, normals: &Attribute, cell_of: &[u32], first: &[u32]) -> Vec<f32> {
        let mut turned = means(&normals.values, 3, cell_of, first.len());
        for (n, &v) in turned.as_chunks_mut::<3>().0.iter_mut().zip(first) {
            let length = (n[0] * n[0] + n[1] * n[1] + n[2] * n[2]).sqrt();
            if length > 1e-6 {
                n.iter_mut().for_each(|x| *x /= length);
            } else {
                n.copy_from_slice(&normals.values[v as usize * 3..][..3]);
            }
        }
        turned
    }

    /// The farthest a source vertex lies from the triangles of `coarse` about its cell; a cell
    /// left with none, whose surface is gone from the level, strays by its diagonal.
    fn strays(&self, coarse: &Coarse) -> f64 {
        let cells = coarse.first.len();
        // The triangles about each cell, one after the other: where each cell's end.
        let mut ends = vec![0u32; cells + 1];
        for &c in &coarse.indices {
            ends[c as usize + 1] += 1;
        }
        for c in 0..cells {
            ends[c + 1] += ends[c];
        }
        let mut next = ends.clone();
        let mut about = vec![0u32; coarse.indices.len()];
        for (corner, &c) in coarse.indices.iter().enumerate() {
            let at = &mut next[c as usize];
            about[*at as usize] = corner as u32 / 3;
            *at += 1;
        }
        let of = |t: u32| [0, 1, 2].map(|k| coarse.indices[t as usize * 3 + k]);
        let mut farthest = 0.0f64;
        for (v, &cell) in coarse.cell_of.iter().enumerate() {
            if cell == NO_CELL {
                continue;
            }
            let p = point(self.positions, v as u32);
            let mut nearest = f64::INFINITY;
            for &t in &about[ends[cell as usize] as usize..ends[cell as usize + 1] as usize] {
                let [a, b, c] = of(t).map(|v| point(&coarse.positions, v));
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
        farthest.sqrt()
    }
}

impl Coarse {
    /// The level's vertices laid after `grown`'s: its triangles over them.
    fn join(self, grown: &mut Grown) -> Vec<u32> {
        let base = (grown.positions.len() / 3) as u32;
        grown.positions.extend(self.positions);
        for (held, own) in grown.carried.iter_mut().zip(self.carried) {
            held.values.extend(own.values);
        }
        grown.origin.extend(self.first);
        self.indices.into_iter().map(|c| c + base).collect()
    }
}

/// The mean, `width` values each, of the values of the vertices each of `cells` cells holds.
fn means(values: &[f32], width: usize, cell_of: &[u32], cells: usize) -> Vec<f32> {
    let mut sums = vec![0f64; cells * width];
    let mut counts = vec![0u32; cells];
    for (v, &cell) in cell_of.iter().enumerate() {
        if cell == NO_CELL {
            continue;
        }
        counts[cell as usize] += 1;
        for k in 0..width {
            sums[cell as usize * width + k] += f64::from(values[v * width + k]);
        }
    }
    (sums.iter().enumerate())
        .map(|(at, sum)| (sum / f64::from(counts[at / width])) as f32)
        .collect()
}
