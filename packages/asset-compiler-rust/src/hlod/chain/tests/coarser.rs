//! Merged levels on a world of many small repeated objects: drawn whole, as a merged mesh is by
//! default, every level draws every triangle under its cells; where its layer asks for a cluster DAG
//! (`clusterDag`), each coarser level, first drawn twice as far, draws fewer where it is first
//! drawn — its actor's DAG cut at the error a pixel of the reference view spans there.
use super::super::builds::world_dag;
use super::*;
use crate::hlod::flatten::pixel_at;
use crate::proxy::cut::selected;
use trillion3d_math::matrix::compose_trs;

/// The HLOD 0 cells along a side of the world, each a tile.
const TILES: usize = 2;

/// The bushes along a side of a tile.
const BUSHES: usize = 8;

/// A bush of sixteen square imprints, each its own four corners — no edge shared, as a tree's
/// leaves —, turned about the upright and stacked, their sides growing from 0.1 m to a metre. An
/// imprint goes whole or not at all, at an error its side sets: the small first.
fn bush() -> (Vec<f32>, Vec<u32>) {
    let (mut positions, mut indices) = (Vec::new(), Vec::new());
    for imprint in 0..16u32 {
        let side = 0.1 * 10f32.powf(imprint as f32 / 15.0);
        let (sin, cos) = (imprint as f32 * 2.4).sin_cos();
        let (height, reach) = (0.5 + 0.3 * imprint as f32, 0.2 * (imprint % 4) as f32);
        for (u, v) in [(0.0, 0.0), (side, 0.0), (side, side), (0.0, side)] {
            let across = reach + u;
            positions.extend([cos * across, height + v, sin * across]);
        }
        let first = 4 * imprint;
        indices.extend([first, first + 1, first + 2, first, first + 2, first + 3]);
    }
    (positions, indices)
}

/// `BUSHES` × `BUSHES` bushes of `cover` on each tile, one HLOD 0 cell a tile, scaled from a quarter
/// at the world's west edge to four times at its east one, so that the errors their imprints go at
/// spread over every distance the levels are drawn from.
fn bushes(cover: &SourceCover) -> Vec<Instance<'_>> {
    let step = TILE / BUSHES as f64;
    (0..TILES * TILES * BUSHES * BUSHES)
        .map(|node| {
            let (cell, bush) = (node / (BUSHES * BUSHES), node % (BUSHES * BUSHES));
            let x = (cell % TILES) as f64 * TILE + (bush % BUSHES) as f64 * step;
            let z = (cell / TILES) as f64 * TILE + (bush / BUSHES) as f64 * step;
            let scale = 0.25 * 16f64.powf(x / (TILES as f64 * TILE));
            Instance {
                hlod: cell,
                material: Some(0),
                matrix: compose_trs([x, 0.0, z], [0.0, 0.0, 0.0, 1.0], [scale; 3]),
                cover,
                instanced: false,
                node,
                mesh: 0,
                track: None,
                fallback: None,
                follow: None,
            }
        })
        .collect()
}

/// Per HLOD level of the simple form's four, the triangles its actors draw where they are first
/// drawn, each merged level's mesh given a cluster DAG or not (`dags`).
fn drawn_by_level(dags: bool) -> [usize; 4] {
    let cover = merged_cover(bush());
    let instances = bushes(&cover);
    let chain = tree(TILES * TILES);
    let hlod = simple(4, dags);
    let (world, _, _, failures, _) = built_with(&instances, hlod, |builder| {
        let jobs = prepared(&instances, &chain, builder);
        world_dag(&instances, &chain, builder, jobs)
    })
    .expect("the world");
    assert!(failures.is_empty(), "{failures:?}");
    let mut drawn = [0usize; 4];
    for (slot, cluster) in world.clusters.iter().enumerate() {
        let cell = &chain[world.hlod(slot)];
        if selected(cluster, pixel_at(cell.seen_from)) {
            drawn[cell.actor_level] += cluster.indices.len() / 3;
        }
    }
    drawn
}

// Behaviour: every merged level merges every bush under its cell — the same triangles at each
// level. Drawn whole, as the simple form's levels are, every level draws them all; where the layers
// ask for a cluster DAG, each coarser level, its cut at the error a pixel spans where it is first
// drawn, twice the one below's, draws fewer: the imprints that share no edge go, the small first, the
// DAG climbing over them.
#[test]
fn a_coarser_merged_level_draws_fewer_triangles_only_where_its_layer_asks_for_a_cluster_dag() {
    let whole = drawn_by_level(false);
    assert!(whole[3] > 0, "{whole:?}");
    assert!(whole[1] == whole[2] && whole[2] == whole[3], "{whole:?}");
    let cut = drawn_by_level(true);
    assert!(cut[3] > 0, "{cut:?}");
    assert!(cut[1] > cut[2] && cut[2] > cut[3], "{cut:?}");
}
