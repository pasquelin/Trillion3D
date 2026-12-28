//! A mesh a few pixels wide draws a few triangles: past the one cluster it coarsens to, the cut
//! goes on in thinner versions of it, drawn by the same error (`dag/levels/thin.rs`).
use super::*;
use crate::dag::clusters_area;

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

// The two solves would cost many times its whole cut: a page of thousands of small meshes opens as
// fast as without them.
#[test]
fn a_small_mesh_is_cut_with_no_thinner_version() {
    for (rings, levels) in [(4, 1), (8, 1), (11, 2)] {
        let (positions, indices) = sphere(rings, 0.06);
        let cut = cut_of(&positions, &indices, &Deformation::default(), true, false);
        let last = cut.pages.iter().map(|p| p.cluster.level).max();
        assert_eq!(last, Some(levels - 1), "{} triangles", indices.len() / 3);
    }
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

/// A tuft of a hundred blades of three triangles, drawn from both sides, as grass a page lays.
fn tuft() -> (Vec<f32>, Vec<u32>) {
    let mut positions = Vec::new();
    for blade in 0..100 {
        let turn = blade as f32 * 2.4;
        let (from, tall) = (0.02 + 0.002 * blade as f32, 0.07 + 0.001 * blade as f32);
        let (cos, sin) = (turn.cos(), turn.sin());
        let bend = [
            (-0.005, 0.0, 0.0),
            (0.005, 0.0, 0.0),
            (-0.003, 0.014, 0.6),
            (0.003, 0.014, 0.6),
        ];
        for (side, out, up) in bend.into_iter().chain([(0.0, 0.04, 1.0)]) {
            let out = from + out;
            positions.extend([cos * out - sin * side, up * tall, sin * out + cos * side]);
        }
    }
    let faces = [0, 1, 2, 2, 1, 3, 2, 3, 4, 2, 1, 0, 3, 1, 2, 4, 3, 2];
    let indices = (0..100).flat_map(|blade| faces.map(|corner| corner + 5 * blade));
    (positions, indices.collect())
}

/// The surface each level of one cluster shows, the lone root's first, of the run-time cut of
/// `positions` and `indices`.
fn shown(positions: &[f32], indices: &[u32]) -> Vec<f32> {
    let none = DagAttributes { carried: &[] };
    let built = build_dag(positions, none, indices, level_settings(), &|| Ok(())).expect("cut");
    let (placed, _) = Grown::arrays(&built.grown, positions, none);
    let last = built.clusters.iter().map(|c| c.level).max();
    let at = |level| built.clusters.iter().filter(move |c| c.level == level);
    (0..=last.expect("a cluster"))
        .filter(|&level| at(level).count() == 1)
        .map(|level| clusters_area(placed, at(level)))
        .collect()
}

// Blades a solve drops leave the tuft barer at any size, which no distance says.
#[test]
fn no_version_shows_under_four_fifths_of_the_surface_of_the_root_it_thins() {
    let pebble = sphere(20, 0.06);
    for (mesh, versions) in [(tuft(), 0..=1), (pebble, 2..=2)] {
        let areas = shown(&mesh.0, &mesh.1);
        assert!(versions.contains(&(areas.len() - 1)), "{areas:?}");
        assert!(
            areas.iter().all(|area| *area >= 0.8 * areas[0]),
            "{areas:?}"
        );
    }
}
