use super::*;
use crate::testing::grid;
mod reach;

/// The cut of a static grid of `n × n` quads, its levels asked for or not, in an order of its own
/// or not.
fn grid_cut(n: usize, levels: bool, ordered: bool) -> Cut {
    let (positions, indices) = grid(n);
    let drawn = Drawn {
        indices: &indices,
        positions: &positions,
        attributes: &[],
        deformation: &Deformation::default(),
        ordered,
        levels,
    };
    cut(&drawn).expect("cut")
}

/// The triangles of `pages`.
fn triangles<'a>(pages: impl Iterator<Item = &'a CutPage>) -> usize {
    pages.map(|page| page.cluster.indices.len() / 3).sum()
}

/// The triangles of the pages at `level`.
fn triangles_at(cut: &Cut, level: usize) -> usize {
    triangles(cut.pages.iter().filter(|page| page.cluster.level == level))
}

#[test]
fn a_static_surface_cut_with_its_levels_reduces_to_coarser_roots() {
    let cut = grid_cut(32, true, false);
    let coarsest = (cut.pages.iter()).map(|page| page.cluster.level).max();
    assert!(coarsest.is_some_and(|level| level > 0), "no coarser level");
    assert!(!cut.groups.is_empty(), "no group");
    assert_eq!(
        triangles_at(&cut, 0),
        32 * 32 * 2,
        "the finest level is the source"
    );
    let roots = triangles(
        cut.pages
            .iter()
            .filter(|p| !p.cluster.parent_error.is_finite()),
    );
    assert!(roots < triangles_at(&cut, 0) / 4, "{roots} root triangles");
    for page in &cut.pages {
        assert!(page.cluster.lod_error <= page.cluster.parent_error);
        assert_eq!(page.page.header.index_count, page.cluster.indices.len());
    }
    assert!(!cut.culling.is_empty());
}

#[test]
fn a_cut_without_levels_or_in_its_own_order_keeps_one_level_of_roots() {
    for (levels, ordered) in [(false, false), (true, true)] {
        let cut = grid_cut(16, levels, ordered);
        assert!(cut.groups.is_empty());
        for page in &cut.pages {
            assert_eq!(page.cluster.level, 0);
            assert!(!page.cluster.parent_error.is_finite());
        }
        assert_eq!(triangles_at(&cut, 0), 16 * 16 * 2);
    }
}

#[test]
fn an_ordered_cut_starts_each_page_where_the_one_before_ended() {
    let cut = grid_cut(16, false, true);
    let mut start = 0;
    for page in &cut.pages {
        assert_eq!(page.start, start);
        start += page.cluster.indices.len() as u32;
    }
}

/// A matrix of column-major sixteen: `scale` on every axis, `at` for its translation.
fn placed(scale: f64, at: [f64; 3]) -> crate::Mat4 {
    let mut matrix = [0.0; 16];
    (matrix[0], matrix[5], matrix[10], matrix[15]) = (scale, scale, scale, 1.0);
    matrix[12..15].copy_from_slice(&at);
    matrix
}

/// The roots two grids' cuts keep, laid one after the other as an assembly's request carries them.
fn two_parts() -> (Vec<f32>, Vec<u32>, Vec<Part>) {
    let (mut positions, mut indices, mut parts) = (Vec::new(), Vec::new(), Vec::new());
    for n in [16, 24] {
        let cover = grid_cut(n, true, false)
            .cover
            .expect("a level cut keeps its roots");
        let (corners, vertices) = (indices.len(), positions.len() / 3);
        positions.extend_from_slice(&cover.positions);
        indices.extend_from_slice(&cover.indices);
        parts.push(Part {
            corners: corners..indices.len(),
            vertices: vertices..positions.len() / 3,
            error: cover.lod_error,
            sphere: cover.sphere,
        });
    }
    (positions, indices, parts)
}

#[test]
fn a_cut_without_levels_keeps_no_roots_and_one_with_levels_keeps_them() {
    assert!(grid_cut(16, false, false).cover.is_none());
    let cut = grid_cut(16, true, false);
    let cover = cut.cover.expect("roots");
    let roots = triangles(cut.pages.iter().filter(|p| p.cluster.is_root()));
    assert_eq!(cover.indices.len() / 3, roots);
    assert!(cover.lod_error > 0.0 && cover.sphere[3] > 0.0);
}

// Placements of different parts merge into the levels above them: each gets the group that
// replaces its root, in its part's space, and the merged levels end in fewer triangles than the
// roots they replace.
#[test]
fn placements_of_different_parts_assemble_into_levels_above_them() {
    let (positions, indices, parts) = two_parts();
    let instances: Vec<(usize, crate::Mat4)> = (0..24)
        .map(|k| {
            (
                k % 2,
                placed(1.0 + (k % 3) as f64 * 0.5, [k as f64 * 30.0, 0.0, 0.0]),
            )
        })
        .collect();
    let assembled = assemble((&positions, &indices, &[]), &parts, &instances).expect("assembles");
    assert_eq!(assembled.parents.len(), instances.len());
    for (parent, &(part, matrix)) in assembled.parents.iter().zip(&instances) {
        let [error, .., radius] = parent.expect("a group replaces every root");
        assert!(error >= parts[part].error, "{error} under the root's own");
        assert!(radius > 0.0 && matrix[0] > 0.0);
    }
    let roots: usize = instances
        .iter()
        .map(|&(part, _)| parts[part].corners.len() / 3)
        .sum();
    let cut = assembled.cut;
    let top = triangles(cut.pages.iter().filter(|p| p.cluster.is_root()));
    assert!(
        !cut.groups.is_empty() && top < roots / 4,
        "{top} of {roots}"
    );
}

#[test]
fn an_assembly_refuses_a_placement_of_no_part() {
    let (positions, indices, parts) = two_parts();
    let instances = [
        (0, placed(1.0, [0.0; 3])),
        (7, placed(1.0, [40.0, 0.0, 0.0])),
    ];
    let refused = assemble((&positions, &indices, &[]), &parts, &instances);
    assert_eq!(refused.err().map(|e| e.code), Some("INVALID_ASSEMBLY"));
}

// A request that does not hold what it names, or one placement alone, is refused by name: the
// page worker never traps on what the page sent.
#[test]
fn an_assembly_refuses_a_request_that_does_not_hold_its_parts() {
    let (positions, indices, mut parts) = two_parts();
    let two = [
        (0, placed(1.0, [0.0; 3])),
        (1, placed(1.0, [40.0, 0.0, 0.0])),
    ];
    let refused = assemble((&positions, &indices, &[]), &parts, &two[..1]);
    assert_eq!(refused.err().map(|e| e.code), Some("INVALID_ASSEMBLY"));
    parts[1].vertices.end += 1_000;
    let refused = assemble((&positions, &indices, &[]), &parts, &two);
    assert_eq!(refused.err().map(|e| e.code), Some("INVALID_ASSEMBLY"));
}

// A placement whose matrix has no inverse stays out of the levels: it gets no group, and keeps
// drawing itself, while the others merge.
#[test]
fn a_placement_with_no_inverse_stays_out_of_the_assembly() {
    let (positions, indices, parts) = two_parts();
    let instances = [
        (0, placed(1.0, [0.0; 3])),
        (1, placed(0.0, [40.0, 0.0, 0.0])),
        (1, placed(1.0, [80.0, 0.0, 0.0])),
    ];
    let assembled = assemble((&positions, &indices, &[]), &parts, &instances).expect("assembles");
    assert!(assembled.parents[1].is_none());
    assert!(assembled.parents[0].is_some() && assembled.parents[2].is_some());
}

/// A closed sphere of `rings × rings` quads, radius `radius`, as the pebbles' (`geometry.sphere`).
fn sphere(rings: usize, radius: f32) -> (Vec<f32>, Vec<u32>) {
    let mut positions = Vec::new();
    for y in 0..=rings {
        let v = y as f32 / rings as f32 * std::f32::consts::PI;
        for x in 0..=rings {
            let u = x as f32 / rings as f32 * std::f32::consts::TAU;
            positions.extend([
                radius * v.sin() * u.cos(),
                radius * v.cos(),
                radius * v.sin() * u.sin(),
            ]);
        }
    }
    let mut indices = Vec::new();
    let row = (rings + 1) as u32;
    for y in 0..rings as u32 {
        for x in 0..rings as u32 {
            let a = y * row + x;
            indices.extend([a, a + row, a + 1, a + 1, a + row, a + row + 1]);
        }
    }
    (positions, indices)
}

// The levels above a field of separate stones stay within the stones: no merged page reaches past
// the box every placed root lies in.
#[test]
fn an_assembly_of_separate_stones_stays_within_their_box() {
    let (positions, indices) = sphere(12, 0.08);
    let drawn = Drawn {
        indices: &indices,
        positions: &positions,
        attributes: &[],
        deformation: &Deformation::default(),
        ordered: false,
        levels: true,
    };
    let cover = cut(&drawn).expect("cut").cover.expect("roots");
    let part = Part {
        corners: 0..cover.indices.len(),
        vertices: 0..cover.positions.len() / 3,
        error: cover.lod_error,
        sphere: cover.sphere,
    };
    let instances: Vec<(usize, crate::Mat4)> = (0..256)
        .map(|k| {
            let (x, z) = ((k % 16) as f64 * 0.3, (k / 16) as f64 * 0.3);
            let mut matrix = placed(1.0, [x, 0.03, z]);
            (matrix[0], matrix[5], matrix[10]) = (1.0 + (k % 3) as f64 * 0.3, 0.6, 1.2);
            (0, matrix)
        })
        .collect();
    let assembled =
        assemble((&cover.positions, &cover.indices, &[]), &[part], &instances).expect("assembles");
    let (low, high) = ([-0.2, -0.1, -0.2], [4.8, 0.2, 4.8]);
    for page in &assembled.cut.pages {
        let [lo, hi] = page.page.bounds;
        for axis in 0..3 {
            assert!(
                lo[axis] >= low[axis] && hi[axis] <= high[axis],
                "level {} page {:?}..{:?} past the stones",
                page.cluster.level,
                lo,
                hi
            );
        }
    }
}
