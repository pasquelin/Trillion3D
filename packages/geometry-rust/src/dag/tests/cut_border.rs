//! The border a cut made of a mesh (`border::cut_border`), kept at every level of its DAG: two tiles
//! of one surface, each built apart, meet along one row of vertices whatever level each draws; and
//! an open sheet keeping it, level by level, printed.
use super::*;
use crate::testing::{grid, on_line, sphere, tile};
use std::collections::BTreeSet;
use trillion3d_page_codec::edges::position_key;

/// Per level of the DAG of `positions` and `indices`: the triangles of the level's clusters and the
/// positions they use on the line `x`. No group stalls.
fn levels((positions, indices): (&[f32], &[u32]), x: f32) -> Vec<(usize, BTreeSet<[u32; 3]>)> {
    let strategy = DagStrategy::QemEndpoints;
    let attributes = DagAttributes::default();
    let built = build_dag(positions, attributes, indices, strategy, &|| Ok(())).expect("dag");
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
// where one cluster of 126 would merge two of its positions. Their triangles per level are printed
// (`--nocapture`). Mutants: the border a cut made left free (`cut_border` finding none, or the
// group's border leaving it out, `Border::of`) thins the row on each side alone from the first
// level; the level that cannot hold it not ending the DAG (`levels.rs`), or its lone group making
// no more clusters than half its children's triangles (`reduce.rs`), merges two of its positions
// at the top; and this fails.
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
        let kept = levels((positions, indices), size);
        for (level, (triangles, on)) in kept.iter().enumerate() {
            println!(
                "{name} tile, level {level}: {triangles} triangles, {} of the row's {} kept",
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
// every vertex of it —, its roots three clusters that hold it; its triangles per level are printed
// (`--nocapture`): what keeping the border costs a sheet cut out of a larger surface.
#[test]
fn an_open_sheet_keeping_its_border_climbs_to_its_roots() {
    let (positions, indices) = grid(64);
    let kept = levels((&positions, &indices), 64.0);
    let row = &kept[0].1;
    assert_eq!(row.len(), 65, "the side's row");
    for (level, (triangles, on)) in kept.iter().enumerate() {
        println!("open sheet, level {level}: {triangles} triangles");
        assert_eq!(on, row, "level {level}: {triangles} triangles");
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
    let cut = cut_border(&positions, &indices, (&[], None));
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
    let cut = cut_border(&positions, &indices, (&[], None));
    let key = |v: u32| position_key(&positions, v);
    for v in [r0, r1, r2] {
        assert!(cut.contains(&key(v)), "the row's vertex {v}");
    }
    for v in 6..10 {
        assert!(!cut.contains(&key(v)), "the pane's vertex {v}");
    }
}

// Behaviour: a merged mesh — a sheet of a hundred small tiles, each its own piece, and a bush of
// imprints standing on it, apart, one piece — keeps the border a cut made on the mesh's box, the
// sheet's rim, every position of it, and none on the own box of a piece far smaller than the mesh:
// neither the tiles' sides nor the bush's outer imprints, which a merged world of bushes would hold at
// every level, the coarsest drawing them all. Mutants: the mesh's box left out (`Boxes::on`) frees
// the rim; a piece deep across its own largest side, not the mesh's (`Faces::of_box`), cuts the
// bush's outer imprints; each fails this.
#[test]
fn a_merged_mesh_keeps_the_cut_on_its_box_and_none_on_its_small_pieces() {
    let n = 40;
    let (mut positions, mut indices) = grid(n);
    // Each block of 4 × 4 quads its own piece, by its triangles' centres.
    let mut pieces: Vec<u32> = (indices.as_chunks::<3>().0.iter())
        .map(|t| {
            let [a, b, c] = t.map(|v| v as usize * 3);
            let centre = |k: usize| (positions[a + k] + positions[b + k] + positions[c + k]) / 3.0;
            (centre(0) / 4.0) as u32 + 10 * (centre(1) / 4.0) as u32
        })
        .collect();
    let on_rim = |v: usize| {
        let (x, y) = (positions[v * 3], positions[v * 3 + 1]);
        x == 0.0 || y == 0.0 || x == n as f32 || y == n as f32
    };
    let rim: BTreeSet<[u32; 3]> = (0..positions.len() / 3)
        .filter(|&v| on_rim(v))
        .map(|v| position_key(&positions, v as u32))
        .collect();
    assert_eq!(rim.len(), 4 * n, "the sheet's rim");
    for imprint in 0..6u32 {
        let first = (positions.len() / 3) as u32;
        let side = 0.2 + 0.04 * imprint as f32;
        let (sin, cos) = (imprint as f32 * 2.4).sin_cos();
        let (low, reach) = (-0.9 + 0.3 * imprint as f32, 0.2 * (imprint % 3) as f32);
        for (u, v) in [(0.0, 0.0), (side, 0.0), (side, side), (0.0, side)] {
            positions.extend([20.0 + cos * (reach + u), 20.0 + sin * (reach + u), low + v]);
        }
        indices.extend([first, first + 1, first + 2, first, first + 2, first + 3]);
        pieces.extend([100, 100]);
    }
    let cut: BTreeSet<[u32; 3]> = cut_border(&positions, &indices, (&pieces, None))
        .into_iter()
        .collect();
    assert_eq!(cut, rim, "the cut is the sheet's rim alone");
}

/// A merged mesh as a cell's actor merges it: its positions, its triangles and each one's piece.
#[derive(Default)]
struct Merged {
    positions: Vec<f32>,
    indices: Vec<u32>,
    pieces: Vec<u32>,
}

impl Merged {
    /// Places `mesh` moved by `at`, its triangles all of piece `piece`.
    fn place(&mut self, (positions, indices): (Vec<f32>, Vec<u32>), at: [f32; 3], piece: u32) {
        let first = (self.positions.len() / 3) as u32;
        for p in positions.as_chunks::<3>().0 {
            self.positions.extend([0, 1, 2].map(|k| p[k] + at[k]));
        }
        self.pieces
            .extend(std::iter::repeat_n(piece, indices.len() / 3));
        self.indices.extend(indices.into_iter().map(|v| v + first));
    }
}

// Behaviour: a cell's merged mesh — ten tiles in a row along x, each its own piece and a tenth of
// the mesh, a stone reaching past their north side and a bush of imprints standing on them, a piece
// each — read on its cell's box keeps the row the tiles lie along the cell's north face, every
// position of it, which neither a tile's own box, under an eighth of the mesh's side, nor the
// mesh's box, which the stone carries past the row, holds: without its cell, the row's two ends
// alone, on the mesh's box. The bush's imprints, inside the cell, hold none. Mutant: the cell's faces
// left out (`Boxes::on`) free the row, and this fails.
#[test]
fn a_merged_mesh_keeps_the_cut_on_its_cell_s_faces_past_an_object_reaching_over_them() {
    let (tiles, quads, size) = (10, 8, 4.0);
    let mut merged = Merged::default();
    for k in 0..tiles {
        merged.place(tile(quads, size, k as f32 * size), [0.0; 3], k);
    }
    let north = |positions: &[f32]| -> BTreeSet<[u32; 3]> {
        (0..positions.len() / 3)
            .filter(|&v| positions[v * 3 + 2] == size)
            .map(|v| position_key(positions, v as u32))
            .collect()
    };
    let row = north(&merged.positions);
    assert_eq!(
        row.len(),
        tiles as usize * quads + 1,
        "the tiles' north row"
    );
    merged.place(sphere(8, 1.0), [20.0, 0.0, size + 0.3], tiles);
    let mut bush = (Vec::new(), Vec::new());
    for imprint in 0..6u32 {
        let first = (bush.0.len() / 3) as u32;
        let side = 0.2 + 0.04 * imprint as f32;
        let (sin, cos) = (imprint as f32 * 2.4).sin_cos();
        let (low, reach) = (0.5 + 0.3 * imprint as f32, 0.2 * (imprint % 3) as f32);
        for (u, v) in [(0.0, 0.0), (side, 0.0), (side, side), (0.0, side)] {
            bush.0
                .extend([cos * (reach + u), low + v, sin * (reach + u)]);
        }
        bush.1
            .extend([first, first + 1, first + 2, first, first + 2, first + 3]);
    }
    let imprints = bush.0.len() / 3;
    merged.place(bush, [10.0, 0.0, 2.0], tiles + 1);
    let Merged {
        positions,
        indices,
        pieces,
    } = &merged;
    let cell = ([0.0, -1e10, 0.0], [tiles as f32 * size, 1e10, size]);
    let cut = cut_border(positions, indices, (pieces, Some(cell)));
    let missing = row.iter().filter(|key| !cut.contains(*key)).count();
    assert_eq!(missing, 0, "positions of the row the cell's face holds not");
    let all = positions.len() / 3;
    let held = (all - imprints..all).filter(|&v| cut.contains(&position_key(positions, v as u32)));
    assert_eq!(held.count(), 0, "positions of the bush's imprints held");
    let free = cut_border(positions, indices, (pieces, None));
    let ends = row.iter().filter(|key| free.contains(*key)).count();
    assert_eq!(ends, 2, "without its cell, the row's ends alone");
}
