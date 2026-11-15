//! A flat fan around its one free vertex `s`, on the border a cut made of a mesh: the row's end
//! `p`, joined to `s` by a hole's edge, and the next position `r` along it, held (`HeldCut`), every
//! other position locked. A solve keeps `p` drawn wherever a collapse that does reaches its target
//! (`simplify/region/collapse/held.rs`), the fan alone at `p` or met there by another.
use crate::dag::border::HeldCut;
use crate::simplify::region::{surface_area, Region};
use trillion3d_page_codec::edges::position_key;
use trillion3d_page_codec::hash::WordSet;

/// The fan's free vertex, the next position along the row and the row's end.
const S: u32 = 0;
const R: u32 = 4;
const P: u32 = 5;

/// The fan's points — `s`, `u`, `b`, `a`, `r`, `p` — then `more`; its four triangles around `s`,
/// the last `(s, r, p)`, `p`'s only one, then `triangles`.
fn fan(more: &[[f32; 3]], triangles: &[u32]) -> (Vec<f32>, Vec<u32>) {
    let points: [[f32; 3]; 6] = [
        [0.0, 0.0, 0.0],
        [1.0, 0.0, 0.0],
        [0.5, 1.0, 0.0],
        [-0.5, 1.0, 0.0],
        [-0.1, 0.0, 0.0],
        [-0.5, -1.0, 0.0],
    ];
    let (u, b, a) = (1, 2, 3);
    let mut indices = vec![S, u, b, S, b, a, S, a, R, S, R, P];
    indices.extend_from_slice(triangles);
    let positions = points.iter().chain(more).flatten().copied().collect();
    (positions, indices)
}

/// The region of `positions` and `indices` solved towards `target` triangles, `r` and `p` held and
/// every vertex but `free` locked: whether the solve holds them (`HeldCut::holds`), and the
/// triangles it left.
fn solve(positions: &[f32], indices: &[u32], free: &[u32], target: usize) -> (bool, usize) {
    let cut: WordSet<[u32; 3]> = [R, P]
        .map(|v| position_key(positions, v))
        .into_iter()
        .collect();
    let area = surface_area(positions, indices);
    let locked = |v: u32| !free.contains(&v);
    let rules = Default::default();
    let mut region = Region::of(positions, &[], &locked, indices, area, rules).expect("region");
    let held = HeldCut::of(&cut, &mut region);
    assert_eq!(held.positions(), 2, "the row's end and the next position");
    let solved = region.solve_from(&mut None, target);
    (held.holds(&solved), solved.indices.len() / 3)
}

// Behaviour: a solve keeps drawn the last position of a cut's row that ends beside a hole, where a
// collapse that leaves it drawn reaches the target. `s` collapsed onto `r` costs about a sixtieth
// of any other collapse — its open edges barely bent — and takes `(s, r, p)` away, `p` drawn by
// nothing; collapsed onto `u` or `b` it leaves `p` and `r` drawn. A free vertex collapsed so onto
// the next position of a rim that ends beside a hole stalled the whole sheet's one group at its
// third level, its 30 clusters left as roots (`tests::corpus`, `attributes-hard-normals-holed`,
// in the compiler). Mutant: `Simplifier::strands_held` answering false
// (`simplify/region/collapse/held.rs`) collapses `s` onto `r`, and this fails.
#[test]
fn a_solve_keeps_drawn_the_end_of_a_cut_beside_a_hole_where_it_can() {
    let (positions, indices) = fan(&[], &[]);
    let (holds, triangles) = solve(&positions, &indices, &[S], 3);
    assert!(triangles <= 3, "a collapse made");
    assert!(holds, "the row's end drawn");
}

// Behaviour: a collapse that takes from a held position one of its last triangles weighs again the
// pair that would then take the rest, though neither of its ends is a vertex of the collapse's
// triangles. The fan met at `p` alone by a sliver `(p, e, f)` of another — two fans meeting at a
// position of the cut, a rim pinched where a hole reaches it —, its free edge `e f` a hundredth of
// a metre long, a metre off `p`: collapsing `e` and `f` costs the sliver's area, about a third of
// `s` onto `r`, and takes it away. `s` onto `r` was weighed while the sliver drew `p`, at no
// penalty; weighed again once `p` is drawn by `(s, r, p)` alone, it costs as merging two locked
// positions, and `s` goes onto `u` or `b` instead. Its old cost, queued, collapsed `s` onto `r`:
// `p` drawn by nothing, the solve refused, its group stalled. Mutant: `Simplifier::across_held`
// handing back no pair (`simplify/region/collapse/held.rs`) leaves that cost queued, and this
// fails.
#[test]
fn a_collapse_taking_a_triangle_from_a_held_position_weighs_again_the_pair_across_it() {
    let (e, f) = (6, 7);
    let sliver = [[-0.505, -2.0, 0.0], [-0.495, -2.0, 0.0]];
    let (positions, indices) = fan(&sliver, &[P, e, f]);
    let (holds, triangles) = solve(&positions, &indices, &[S, e, f], 3);
    assert!(triangles <= 3, "two collapses made");
    assert!(holds, "the row's end drawn");
}

// Behaviour: a solve takes away whole no piece cut off at a held position from what the input
// joined it to there. The fan met at `p` alone by a sliver `(p, x, y)`, its free edge `x y` four
// centimetres long, a metre off `p`, and a triangle apart, its vertices free. `s` onto `r` goes
// first, the cheapest, `p` still drawn by the sliver — a piece on its own from then on, whose
// collapse costs its area, less than the triangle apart's, and takes `p`'s last triangle: the
// fan's triangles left in its piece of the input, it costs as merging two locked positions, and
// the triangle apart goes instead. Judged on the piece left as it was, the sliver went: `p` drawn
// by nothing, while `s`, which the input joined to it there, is drawn at `r` — the solve refused
// (`HeldCut::holds`), its group stalled. Mutant: `Simplifier::takes_pieces` answering true
// (`simplify/region/collapse/held.rs`) takes the sliver away, and this fails.
#[test]
fn a_solve_takes_away_whole_no_piece_cut_off_at_a_held_position() {
    let (x, y, q) = (6, 7, 8);
    let more = [
        [-0.52, -2.0, 0.0],
        [-0.48, -2.0, 0.0],
        [3.0, 0.0, 0.0],
        [3.5, 0.0, 0.0],
        [3.25, 0.2, 0.0],
    ];
    let (positions, indices) = fan(&more, &[P, x, y, q, q + 1, q + 2]);
    let (holds, triangles) = solve(&positions, &indices, &[S, x, y, q, q + 1, q + 2], 3);
    assert!(triangles <= 3, "two collapses made");
    assert!(holds, "the row's end drawn");
}
