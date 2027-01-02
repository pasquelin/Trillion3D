//! A LARGE FREE CUT SPREAD OVER SPATIAL PARTS: its triangles split at medians of their centres
//! into parts of a few tens of thousands (`spread_parts`), each part clustered alone (`cluster`),
//! the parts' clusters one after the other (`joined`). The parts are independent, so the run-time
//! cut hands them to several page workers (`geometry-rust/src/runtime/shared.rs`); one thread
//! makes the same clusters, in the same order. Every triangle lies in one part, so the clusters
//! hold the source's triangles, each once; a cluster never crosses two parts.
use super::{cluster, point, Caps, Clustered};
use crate::split::{bisect_least_cost, centres_and_boxes};

/// The triangles a free cut holds per part, about: under it, a cut is one part.
pub const SPREAD_TRIANGLES: usize = 32_768;

/// The parts a free cut of `count` triangles spreads over: one more than the whole
/// `SPREAD_TRIANGLES` it holds, so each part holds half that to all of it (one part below it).
pub fn spread_count(count: usize) -> usize {
    count / SPREAD_TRIANGLES + 1
}

/// The triangles of `indices` over `positions` in `parts` spatial parts, each part its triangles'
/// corners in their source order: the triangles split at a rank on the axis of least cost
/// (`bisect_least_cost`), each side's share of the triangles its share of the parts, until a side
/// is one part. One part, or fewer than two triangles: `indices` as they are.
pub fn spread_parts(positions: &[f32], indices: &[u32], parts: usize) -> Vec<Vec<u32>> {
    let triangles = indices.as_chunks::<3>().0;
    if parts <= 1 || triangles.len() < 2 {
        return vec![triangles.as_flattened().to_vec()];
    }
    let corners = triangles.iter().map(|t| t.map(|v| point(positions, v)));
    let (centres, boxes) = centres_and_boxes(corners);
    let mut ids: Vec<usize> = (0..triangles.len()).collect();
    let mut sides = Vec::with_capacity(parts);
    split(&mut ids, parts, &centres, &|id| boxes[id], &mut sides);
    (sides.into_iter())
        .map(|side| {
            side.sort_unstable();
            side.iter().flat_map(|&t| triangles[t]).collect()
        })
        .collect()
}

/// Splits `ids` into `parts` sides, pushed on `out` in order (`spread_parts`).
fn split<'a>(
    ids: &'a mut [usize],
    parts: usize,
    centres: &[[f64; 3]],
    bounds: &dyn Fn(usize) -> ([f64; 3], [f64; 3]),
    out: &mut Vec<&'a mut [usize]>,
) {
    let first = parts / 2;
    let at = ids.len() * first / parts.max(1);
    if parts <= 1 || at == 0 {
        out.push(ids);
        return;
    }
    bisect_least_cost(ids, centres, bounds, at);
    let (a, b) = ids.split_at_mut(at);
    split(a, first, centres, bounds, out);
    split(b, parts - first, centres, bounds, out);
}

/// The clusters of `parts`, one after the other: each part's ends moved past the parts before it.
pub fn joined(parts: impl IntoIterator<Item = Clustered>) -> Clustered {
    let mut out = Clustered {
        indices: Vec::new(),
        ends: Vec::new(),
    };
    for part in parts {
        let base = out.indices.len();
        out.ends.extend(part.ends.iter().map(|&end| end + base));
        out.indices.extend(part.indices);
    }
    out
}

/// The free clusters of `indices` over `positions` within `caps`, spread over the parts their
/// count calls for (`spread_count`): each part clustered alone (`cluster`), the parts in order.
pub fn cluster_spread(positions: &[f32], indices: &[u32], caps: Caps) -> Clustered {
    let parts = spread_parts(positions, indices, spread_count(indices.len() / 3));
    joined(
        parts
            .iter()
            .map(|part| cluster(positions, part, caps, false)),
    )
}
