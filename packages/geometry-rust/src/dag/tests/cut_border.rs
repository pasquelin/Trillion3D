//! The border a cut made of a mesh (`border::cut_border`), kept at every level of its DAG: two tiles
//! of one surface, each built apart, meet along one row of vertices whatever level each draws; and
//! what keeping it costs an open sheet, level by level, printed.
use super::*;
use crate::testing::{grid, on_line, sphere, tile};
use std::collections::BTreeSet;
use trillion3d_page_codec::edges::position_key;

/// Per level of the DAG of `positions` and `indices`, its border a cut made kept or not: the
/// triangles of the level's clusters and the positions they use on the line `x`. No group stalls.
fn levels(
    (positions, indices): (&[f32], &[u32]),
    cut_border: bool,
    x: f32,
) -> Vec<(usize, BTreeSet<[u32; 3]>)> {
    let settings = DagSettings {
        cut_border,
        ..DagSettings::from(DagStrategy::QemEndpoints)
    };
    let attributes = DagAttributes::default();
    let built = build_dag(positions, attributes, indices, settings, &|| Ok(())).expect("dag");
    assert!(built.stalls.is_empty(), "{:?}", built.stalls);
    let drawn = built
        .grown
        .map_or_else(|| positions.to_vec(), |grown| grown.positions);
    let depth = built.clusters.iter().map(|c| c.level).max().unwrap_or(0);
    (0..=depth)
        .map(|level| {
            let corners: Vec<u32> = (built.clusters.iter())
                .filter(|c| c.level == level)
                .flat_map(|c| c.indices.iter().copied())
                .collect();
            (corners.len() / 3, on_line(&drawn, &corners, x))
        })
        .collect()
}

// Behaviour: two tiles of one surface side by side, as the city's far field lays its terrain —
// 2048 triangles, 128 border edges each —, each built into its DAG apart, use at every level, the
// roots too, every vertex of the row they meet along, at its position bit for bit — the heights
// equal on both sides —, and no position off it: no crack opens between them, whatever level each
// draws. The DAG still climbs, its roots the coarsest level that holds the border — 252 triangles
// where one cluster of 126 would merge two of its positions. Their triangles per level, the border
// kept and left free, are printed (`--nocapture`). Mutants: the border a cut made left free
// (`DagSettings::cut_border` read as false, `cut_border` finding none, or the solve's lock leaving
// it out, `solved.rs`) thins the row on each side alone from the first level; the level that cannot
// hold it not ending the DAG (`levels.rs`), or its lone group making no more clusters than half its
// children's triangles (`reduce.rs`), merges two of its positions at the top; and this fails.
#[test]
fn two_tiles_built_apart_meet_along_one_row_at_every_level() {
    let (n, size) = (32, 12.0);
    let (west, east) = (tile(n, size, 0.0), tile(n, size, size));
    let row = on_line(&west.0, &west.1, size);
    assert_eq!(row.len(), n + 1, "the source's row");
    assert_eq!(
        on_line(&east.0, &east.1, size),
        row,
        "the tiles meet along one row"
    );
    let border = 4 * n;
    for (name, (positions, indices)) in [("west", &west), ("east", &east)] {
        let kept = levels((positions, indices), true, size);
        let free = levels((positions, indices), false, size);
        for (level, (triangles, on)) in kept.iter().enumerate() {
            let (free_triangles, free_on) =
                (free.get(level)).map_or((0, 0), |(triangles, on)| (*triangles, on.len()));
            println!(
                "{name} tile, level {level}: {triangles} triangles, {} of the row's {} kept; \
                 border free: {free_triangles} triangles, {free_on} kept",
                on.len(),
                row.len(),
            );
        }
        for (level, (triangles, on)) in kept.iter().enumerate() {
            assert_eq!(on, &row, "{name}, level {level}: {triangles} triangles");
        }
        let counts: Vec<usize> = kept.iter().map(|(triangles, _)| *triangles).collect();
        let roots = counts[counts.len() - 1];
        assert!(counts.len() > 3, "{name}: the DAG climbs: {counts:?}");
        // Two clusters, the fewest that hold the border: one would merge two of its positions.
        assert!(
            roots >= border && roots <= 2 * DAG_CLUSTER_TRIANGLES,
            "{name}: {counts:?}"
        );
    }
}

// Behaviour: an open sheet whose border lies on its box — 8192 triangles, 256 border edges — climbs
// to its roots with no group stalled, its border kept whole at every level — the row along one side
// every vertex of it —, its roots three clusters that hold it; its triangles per level, kept and
// left free, are printed (`--nocapture`): what keeping the border costs a sheet cut out of a larger
// surface.
#[test]
fn an_open_sheet_keeping_its_border_climbs_to_its_roots() {
    let (positions, indices) = grid(64);
    let kept = levels((&positions, &indices), true, 64.0);
    let free = levels((&positions, &indices), false, 64.0);
    let row = &kept[0].1;
    assert_eq!(row.len(), 65, "the side's row");
    for (level, (triangles, on)) in kept.iter().enumerate() {
        assert_eq!(on, row, "level {level}: {triangles} triangles");
    }
    for level in 0..kept.len().max(free.len()) {
        let count = |of: &[(usize, BTreeSet<[u32; 3]>)]| of.get(level).map_or(0, |l| l.0);
        println!(
            "open sheet, level {level}: {} triangles border kept, {} border free",
            count(&kept),
            count(&free),
        );
    }
    assert!(
        kept.len() > 2 && kept[0].0 == indices.len() / 3,
        "{} levels",
        kept.len()
    );
    assert!(kept.last().expect("a root").0 < kept[0].0 / 8);
}

// Behaviour: a closed sphere drawn as a grid rolled over its poles has no border a cut made: its
// bottom pole's copies, a rounding apart on the face of its box, make no edge, and its seam lies
// inside the box — so its DAG keeps nothing more than a closed mesh's. Mutant: the edges of no
// length counted (`border.rs`) lock the pole's thirteen copies at every level, the stones of an
// assembly's roots coarser elsewhere, and this fails.
#[test]
fn a_sphere_has_no_border_a_cut_made() {
    let (positions, indices) = sphere(12, 0.08);
    let cut = cut_border(&positions, &indices, &[]);
    assert!(cut.is_empty(), "{} positions", cut.len());
}

// Behaviour: a fold a simplification laid on the cut — a triangle lying in the face of the box,
// two of its edges the border, against a triangle of the surface that leaves the face — keeps its
// border's middle position, which no other open edge ends: a fallback's region or a merged actor's
// mesh recomputes the border over such a fold. A pane lying in the face apart from the surface
// stays free. Mutant: an edge counted only where its own triangle leaves the face (`border.rs`'s
// `attached` left out) frees the fold's middle, and this fails.
#[test]
fn a_fold_laid_on_the_cut_keeps_its_border_and_a_pane_apart_stays_free() {
    // The cut along x = 0: r0, r1, r2 up its row, the fold (r1, r2, r0) lying in it, r1 a tenth
    // up; q inside, s0 and s2 on the far side, s2 past the pane; a pane on the face, apart, from
    // z = 2 to 3, on no other face of the box.
    let points: [[f32; 3]; 10] = [
        [0.0, 0.0, 0.0],
        [0.0, 0.1, 0.5],
        [0.0, 0.0, 1.0],
        [0.5, 0.0, 0.5],
        [1.0, 0.0, 0.0],
        [1.0, 0.0, 4.0],
        [0.0, 0.0, 2.0],
        [0.0, 0.1, 2.0],
        [0.0, 0.1, 3.0],
        [0.0, 0.0, 3.0],
    ];
    let positions: Vec<f32> = points.concat();
    let (r0, r1, r2, q, s0, s2) = (0, 1, 2, 3, 4, 5);
    let indices = [
        r1, r2, r0, r0, r2, q, r0, q, s0, q, r2, s2, q, s2, s0, 6, 7, 8, 6, 8, 9,
    ];
    let cut = cut_border(&positions, &indices, &[]);
    let key = |v: u32| position_key(&positions, v);
    for v in [r0, r1, r2] {
        assert!(cut.contains(&key(v)), "the row's vertex {v}");
    }
    for v in 6..10 {
        assert!(!cut.contains(&key(v)), "the pane's vertex {v}");
    }
}
