//! A mesh whose border a cut made (`border::cut_border`) fills more clusters than a level of one
//! group holds (`DAG_GROUP_MAX`): every level has several groups, and those along that border hold
//! it as they reduce, or pass their clusters up as they are — never its surface left drawn by
//! nothing at a distance.
use super::*;
use crate::dag::border::HeldCut;
use crate::simplify::region::{surface_area, Region};
use crate::testing::grid;
use std::collections::BTreeSet;
use trillion3d_page_codec::edges::position_key;
use trillion3d_page_codec::hash::WordSet;

/// Segments a side of the frame's rims: its outer rim's 4400 positions, the border a cut made,
/// fill 35 clusters, past a level of one group's 32.
const SEGMENTS: usize = 1100;

/// A frame a metre wide around a 100 m square lying flat, its two rims of `SEGMENTS` segments a
/// side, one quad between them per segment; and inside it, apart, a sheet of 48 × 48 quads rolling
/// two metres up and down: the frame's outer rim lies on its box's faces, the sheet's rim inside.
fn framed_sheet() -> (Vec<f32>, Vec<u32>) {
    let around = 4 * SEGMENTS;
    // The point of a square rim from `low` to `high` at `at` segments round from its low corner.
    let rim = |at: usize, low: f32, high: f32| {
        let t = (at % SEGMENTS) as f32 / SEGMENTS as f32;
        let (up, down) = (low + (high - low) * t, high - (high - low) * t);
        match at / SEGMENTS {
            0 => [up, low, 0.0],
            1 => [high, up, 0.0],
            2 => [down, high, 0.0],
            _ => [low, down, 0.0],
        }
    };
    let mut positions: Vec<f32> = (0..around).flat_map(|at| rim(at, 0.0, 100.0)).collect();
    positions.extend((0..around).flat_map(|at| rim(at, 1.0, 99.0)));
    let mut indices = Vec::new();
    for at in 0..around {
        let (p0, p1) = (at as u32, ((at + 1) % around) as u32);
        let (q0, q1) = (p0 + around as u32, p1 + around as u32);
        indices.extend([p0, p1, q1, p0, q1, q0]);
    }
    let (sheet, inside) = grid(48);
    let base = (positions.len() / 3) as u32;
    let laid = |x: f32| 20.0 + x * 60.0 / 48.0;
    let points = sheet.as_chunks::<3>().0.iter();
    positions.extend(points.flat_map(|&[x, y, z]| [laid(x), laid(y), z]));
    indices.extend(inside.iter().map(|&v| v + base));
    (positions, indices)
}

// Behaviour: a frame whose outer rim — the border a cut made — fills more clusters than one group
// holds, around a sheet apart: the frame's groups reduce at the first level, each making as many
// clusters as that border fills in it, none stalls there; past it, a group that cannot reduce while
// holding it passes its clusters up as they are; every group the DAG keeps makes a coarser cluster,
// and its roots draw every position of that border. Each group used to make half its children's
// triangles whatever border it held, the frame's stalling at the first level, kept with no outputs:
// past their error the frame drawn by nothing, a hole along the cut at a distance. Mutants: a
// group's parents its children's triangles halved alone (`reduce.rs`) stalls the frame's groups at
// the first level; a stalled group kept with its children and no outputs (`levels.rs`) leaves its
// positions to no root; each fails this.
#[test]
fn a_cut_too_long_for_one_group_is_held_at_every_level() {
    let (positions, indices) = framed_sheet();
    let cut = cut_border(&positions, &indices, (&[], None));
    assert_eq!(cut.len(), 4 * SEGMENTS, "the frame's outer rim");
    let strategy = DagStrategy::QemEndpoints;
    let attributes = DagAttributes::default();
    let built = build_dag(&positions, attributes, &indices, strategy, &|| Ok(())).expect("dag");
    let stalled: Vec<usize> = built.stalls.iter().map(|stall| stall.level).collect();
    assert!(
        stalled.iter().all(|&level| level > 1),
        "stalls at {stalled:?}"
    );
    for (index, group) in built.groups.iter().enumerate() {
        assert!(
            !group.outputs.is_empty(),
            "group {index}, level {}",
            group.level
        );
    }
    let drawn = (built.grown).map_or_else(|| positions.clone(), |grown| grown.positions);
    let roots: BTreeSet<[u32; 3]> = (built.clusters.iter())
        .filter(|cluster| cluster.group.is_none())
        .flat_map(|cluster| cluster.indices.iter().map(|&v| position_key(&drawn, v)))
        .collect();
    let missing = cut.iter().filter(|key| !roots.contains(*key)).count();
    assert_eq!(missing, 0, "positions of the cut no root draws");
}

// Behaviour: a solve that leaves a position of the border a cut made drawn by none of its triangles
// does not hold that border, though it moved none of its vertices: two of the rim's locked
// positions merged at the second, the corners at the first pointed at the second's vertex and the
// triangle that ran both gone, as the simplifier makes them one (`collapse/fixup.rs`) where every
// optimiser fails and the merge lands on an end; the neighbour that keeps the first position
// cracks from it. Mutant: `HeldCut::holds` reading only the vertices a solve moved, as
// `Border::holds_cut` did, answers that it holds, and this fails.
#[test]
fn a_solve_merging_two_positions_of_the_cut_at_one_of_them_does_not_hold_it() {
    let (positions, indices) = grid(4);
    let cut = cut_border(&positions, &indices, (&[], None));
    let area = surface_area(&positions, &indices);
    let rules = Default::default();
    let mut region = Region::of(&positions, &[], &|_| true, &indices, area, rules).expect("region");
    let held = HeldCut::of(&cut, &mut region);
    assert_eq!(held.positions(), 4 * 4, "the sheet's rim");
    let mut solved = region.unsimplified();
    assert!(held.holds(&solved), "the region as it was");
    // The rim's corner (0, 0) merged at its neighbour (1, 0), both on it.
    let local = |v: u32| region.remap.iter().position(|&r| r == v).expect("used") as u32;
    let (gone, kept) = (local(0), local(1));
    let triangles = solved.indices.as_chunks::<3>().0.iter();
    solved.indices = (triangles.map(|t| t.map(|v| if v == gone { kept } else { v })))
        .filter(|[a, b, c]| a != b && b != c && c != a)
        .flatten()
        .collect();
    assert_eq!(solved.indices.len(), indices.len() - 3, "one triangle gone");
    assert!(
        !held.holds(&solved),
        "a position of the cut drawn by nothing"
    );
}

// Behaviour: a solve that takes away whole a card standing on the border a cut made — both its
// triangles, as a group takes a bush's whose foot lies on a face of its mesh's box — holds that
// border: nothing is left there to meet a neighbour, where a position merged into its neighbour
// along the row leaves the surface around it drawn (the test above). Every group that took such a
// card stalled, and the coarsest merged levels of a world of bushes drew no fewer triangles than
// the ones below (`hlod::chain::tests::coarser`). Mutant: `HeldCut::holds` asking every position
// drawn, as 36857fcafa wrote it, answers that the solve does not hold it, and this fails.
#[test]
fn a_solve_taking_a_card_on_the_cut_away_whole_holds_it() {
    let (mut positions, mut indices) = grid(4);
    // A card standing apart on the face `y = 0` of the sheet's box, inside it.
    let first = (positions.len() / 3) as u32;
    positions.extend([1.0, 0.0, 1.0, 2.0, 0.0, 1.0, 2.0, 1.0, 1.0, 1.0, 1.0, 1.0]);
    indices.extend([first, first + 1, first + 2, first, first + 2, first + 3]);
    let cut = cut_border(&positions, &indices, (&[], None));
    let area = surface_area(&positions, &indices);
    let rules = Default::default();
    let mut region = Region::of(&positions, &[], &|_| true, &indices, area, rules).expect("region");
    let held = HeldCut::of(&cut, &mut region);
    assert_eq!(
        held.positions(),
        4 * 4 + 2,
        "the sheet's rim and the card's foot"
    );
    let mut solved = region.unsimplified();
    let card = |v: u32| region.remap[v as usize] >= first;
    let triangles = solved.indices.as_chunks::<3>().0.iter();
    solved.indices = (triangles.filter(|t| !t.iter().any(|&v| card(v))))
        .flatten()
        .copied()
        .collect();
    assert_eq!(solved.indices.len(), indices.len() - 6, "the card gone");
    assert!(
        held.holds(&solved),
        "a card taken whole leaves the cut free"
    );
}

// Behaviour: a solve keeps drawn the last position of a cut's row that ends beside a hole, where a
// collapse that leaves it drawn reaches the target. A flat fan around its one free vertex `s`: the
// row's end `p`, joined to `s` by the hole's edge, and the next position `r` draw one triangle with
// `s`, `p`'s only one. `s` collapsed onto `r` costs about a sixtieth of any other collapse — its
// open edges barely bent — and takes that triangle away, `p` drawn by nothing; collapsed onto `u`
// or `b` it leaves `p` and `r` drawn. A free vertex collapsed so onto the next position of a rim
// that ends beside a hole stalled the whole sheet's one group at its third level, its 30 clusters
// left as roots (`tests::corpus`, `attributes-hard-normals-holed`, in the compiler). Mutant:
// `Simplifier::strands_held` answering false (`simplify/region/collapse/held.rs`) collapses `s`
// onto `r`, and this fails.
#[test]
fn a_solve_keeps_drawn_the_end_of_a_cut_beside_a_hole_where_it_can() {
    let (s, u, b, a, r, p) = (0u32, 1, 2, 3, 4, 5);
    let points: [[f32; 3]; 6] = [
        [0.0, 0.0, 0.0],
        [1.0, 0.0, 0.0],
        [0.5, 1.0, 0.0],
        [-0.5, 1.0, 0.0],
        [-0.1, 0.0, 0.0],
        [-0.5, -1.0, 0.0],
    ];
    let positions = points.concat();
    let indices = [s, u, b, s, b, a, s, a, r, s, r, p];
    let cut: WordSet<[u32; 3]> = [r, p]
        .map(|v| position_key(&positions, v))
        .into_iter()
        .collect();
    let area = surface_area(&positions, &indices);
    let rules = Default::default();
    let mut region =
        Region::of(&positions, &[], &|v| v != s, &indices, area, rules).expect("region");
    let held = HeldCut::of(&cut, &mut region);
    assert_eq!(held.positions(), 2, "the row's end and the next position");
    let solved = region.solve_from(&mut None, 3);
    assert!(solved.indices.len() <= 3 * 3, "a collapse made");
    assert!(held.holds(&solved), "the row's end drawn");
}
