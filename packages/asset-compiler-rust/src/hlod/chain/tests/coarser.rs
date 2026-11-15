//! A chain's merged levels on a world of many small repeated objects, the simple form's or a host's
//! own: each coarser level, first drawn twice as far, draws fewer triangles where it is first drawn
//! — its actor's cluster DAG (`clusterDag`, a merged layer's default) cut at the error a pixel of
//! the reference view spans there.
use super::super::builds::world_dag;
use super::*;
use crate::hlod::flatten::pixel_at;
use crate::proxy::cut::selected;
use trillion3d_math::matrix::compose_trs;

/// The HLOD 0 cells along a side of the world, each a tile.
const TILES: usize = 2;

/// The bushes along a side of a tile.
const BUSHES: usize = 8;

/// A bush of sixteen square cards, each its own four corners — no edge shared, as a tree's
/// leaves —, turned about the upright and stacked, their sides growing from 0.1 m to a metre. A
/// card goes whole or not at all, at an error its side sets: the small first.
fn bush() -> (Vec<f32>, Vec<u32>) {
    let (mut positions, mut indices) = (Vec::new(), Vec::new());
    for card in 0..16u32 {
        let side = 0.1 * 10f32.powf(card as f32 / 15.0);
        let (sin, cos) = (card as f32 * 2.4).sin_cos();
        let (height, reach) = (0.5 + 0.3 * card as f32, 0.2 * (card % 4) as f32);
        for (u, v) in [(0.0, 0.0), (side, 0.0), (side, side), (0.0, side)] {
            let across = reach + u;
            positions.extend([cos * across, height + v, sin * across]);
        }
        let first = 4 * card;
        indices.extend([first, first + 1, first + 2, first, first + 2, first + 3]);
    }
    (positions, indices)
}

/// `BUSHES` × `BUSHES` bushes of `cover` on each tile, one HLOD 0 cell a tile, scaled from a quarter
/// at the world's west edge to four times at its east one, so that the errors their cards go at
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

/// That the actors of the bushes' chain under `hlod` draw, where they are first drawn, fewer
/// triangles level after level, and some at the coarsest.
fn draws_fewer_level_after_level(hlod: crate::Hlod) {
    let cover = merged_cover(bush());
    let instances = bushes(&cover);
    let chain = tree(TILES * TILES);
    let (world, _, _, failures, _) = built_with(&instances, hlod, |builder| {
        let jobs = prepared(&instances, &chain, builder);
        world_dag(&instances, &chain, builder, jobs)
    })
    .expect("the world");
    assert!(failures.is_empty(), "{failures:?}");
    // Per HLOD level, the triangles its actors draw where they are first drawn.
    let mut drawn = [0usize; 4];
    for (slot, cluster) in world.clusters.iter().enumerate() {
        let cell = &chain[world.hlod(slot)];
        if selected(cluster, pixel_at(cell.seen_from)) {
            drawn[cell.actor_level] += cluster.indices.len() / 3;
        }
    }
    assert!(drawn[3] > 0, "{drawn:?}");
    assert!(drawn[1] > drawn[2] && drawn[2] > drawn[3], "{drawn:?}");
}

// Behaviour: under the simple form, every merged level merges every bush under its cell — the same
// triangles at each level —, and each coarser level, its cut at the error a pixel spans where it
// is first drawn, twice the one below's, draws fewer: the cards that share no edge go, the small
// first, the DAG climbing over them. Drawn whole, as a merged mesh without a cluster DAG is, every
// level would draw them all.
#[test]
fn each_coarser_merged_level_draws_fewer_triangles_where_it_is_first_drawn() {
    let hlod = crate::Hlod::read(Some(&json!({"levels": 4}))).expect("the simple form reads");
    draws_fewer_level_after_level(hlod);
}

// Behaviour: a host's own chain of merged layers naming no cluster DAG draws fewer triangles level
// after level as the simple form's does: a merged layer's mesh gets one unless the layer refuses
// it (`clusterDag: false`), where the full form's merged layers were drawn whole, every level the
// same triangles.
#[test]
fn a_full_form_chain_of_merged_layers_draws_fewer_triangles_level_after_level() {
    draws_fewer_level_after_level(merged_levels(
        |level| json!({"name": format!("hlod{level}"), "builder": "merge", "lodSelection": "lowest"}),
    ));
}
