//! A mesh a few pixels wide draws a few triangles: past the one cluster it coarsens to, the cut
//! goes on in thinner versions of it, drawn by the same error (`dag/levels/thin.rs`).
use super::*;

/// The triangles the cut draws of `cut` where an error of `error` shows a pixel: one level at every
/// place, as the GPU's cut rule draws them.
fn drawn_at(cut: &Cut, error: f64) -> usize {
    triangles(
        (cut.pages.iter())
            .filter(|p| p.cluster.lod_error <= error && p.cluster.parent_error > error),
    )
}

/// The cut of a pebble: a ball of radius 0.06, 1 064 triangles, as the page of issue 1859 makes one.
fn pebble() -> Cut {
    let (positions, indices) = sphere(20, 0.06);
    cut_of(&positions, &indices, &Deformation::default(), true, false)
}

#[test]
fn the_triangles_of_a_far_copy_fall_with_its_size_on_screen() {
    let cut = pebble();
    // Its width in pixels, one pixel of error allowed, down to two pixels.
    let drawn = [64.0, 16.0, 8.0, 4.0, 2.0].map(|pixels| drawn_at(&cut, 0.12 / pixels));
    assert!(drawn[0] > 100, "near, it keeps its triangles: {drawn:?}");
    assert!(drawn.is_sorted_by(|near, far| near >= far), "{drawn:?}");
    assert!(drawn[4] <= 32, "two pixels wide: {drawn:?}");
    assert!(drawn[4] > 0, "never nothing");
}

#[test]
fn a_thinned_root_is_one_chain_of_rising_errors_and_costs_less_than_a_cluster() {
    let cut = pebble();
    let whole = cut.cover.as_ref().expect("roots").indices.len() / 3;
    let mut chain: Vec<&DagCluster> = (cut.groups.iter())
        .filter(|group| group.children.len() == 1)
        .map(|group| &cut.pages[group.outputs[0]].cluster)
        .collect();
    chain.sort_by(|a, b| a.lod_error.total_cmp(&b.lod_error));
    assert_eq!(chain.len(), 2, "half the cluster, then half of that");
    assert!(chain[0].triangles() >= 2 * chain[1].triangles());
    assert!(whole >= 2 * chain[0].triangles());
    assert!(chain.last().is_some_and(|last| last.is_root()));
    let added: usize = chain.iter().map(|c| c.triangles()).sum();
    assert!(added < DAG_CLUSTER_TRIANGLES, "{added} triangles added");
}

// A mesh of one cluster has no level above it but the thinner versions of it.
#[test]
fn a_mesh_of_one_cluster_thins_too() {
    let (positions, indices) = sphere(6, 0.06);
    assert!(indices.len() / 3 <= DAG_CLUSTER_TRIANGLES);
    let cut = cut_of(&positions, &indices, &Deformation::default(), true, false);
    let near = triangles_at(&cut, 0);
    assert_eq!(drawn_at(&cut, 0.0), near, "near, its source");
    assert!(near > 32);
    assert!(drawn_at(&cut, 0.06) <= 16);
}

// What an assembly climbs from is the last cluster whole: the merged levels are never made of a
// version meant for a few pixels.
#[test]
fn a_cut_keeps_its_last_cluster_whole_for_an_assembly() {
    let cut = pebble();
    let covered = cut.cover.as_ref().expect("roots").indices.len() / 3;
    let roots = triangles(cut.pages.iter().filter(|p| p.cluster.is_root()));
    assert!(covered > DAG_CLUSTER_TRIANGLES / 2, "{covered} triangles");
    assert!(
        3 * roots <= covered,
        "whole, not thinned: {roots} of {covered}"
    );
}

// A sheet whose open border stands on its box — a tile cut out of a ground — keeps every point of
// that border, so its neighbour's still meets it: it is thinned within, no further than that border
// leaves room for.
#[test]
fn a_tile_thins_within_the_border_its_neighbour_meets() {
    let n = 16;
    let cut = grid_cut(n, true, false);
    let whole = cut.cover.as_ref().expect("roots").indices.len() / 3;
    let roots = triangles(cut.pages.iter().filter(|p| p.cluster.is_root()));
    // A sheet with no point inside has two triangles fewer than its border has points.
    assert!(roots >= 4 * n - 2, "{roots} triangles lose the border");
    assert!(roots < whole, "{roots} of {whole}");
}
