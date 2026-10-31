use super::*;
use crate::testing::grid;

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
