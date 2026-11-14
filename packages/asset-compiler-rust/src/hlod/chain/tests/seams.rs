//! Two tiles of one surface in two HLOD 0 cells side by side, as the city's far field lays its
//! terrain: the actors the merged layer makes of their cells, each built apart, meet along one row
//! of vertices at every level of their DAGs — the border a cut made of each actor's mesh kept as
//! its source's is (`dag::cut_border`).
use super::super::builds::world_dag;
use super::*;
use std::collections::BTreeMap;
use trillion3d_geometry::testing::{on_line, tile};

/// The triangles beside its border a level needs to keep every position of it: a triangulation of
/// a border's `b` positions alone holds `b - 2`, and the solves place a few more.
const ROOM: usize = 32;

// Behaviour: under the simple form, the actors of two HLOD 0 cells side by side, one tile each,
// use at every level of their DAGs whose triangles can hold their border every vertex of the row
// the tiles meet along, at its position bit for bit — the heights equal on both sides —, and at
// every level no position off that row: no crack opens between the cells, whatever level each
// actor draws. Their triangles per level are printed (`--nocapture`). Mutant: the actor's DAG
// leaving the border a cut made free (`cut_border: false` in `builds.rs`) thins the row on each
// side alone from the actor's first level, and this fails.
#[test]
fn the_actors_of_two_tiles_side_by_side_meet_along_one_row_at_every_level() {
    let (n, size) = (16, 12.0);
    let (west, east) = (tile(n, size, 0.0), tile(n, size, size));
    let row = on_line(&west.0, &west.1, size);
    assert_eq!(
        on_line(&east.0, &east.1, size),
        row,
        "the tiles meet along one row"
    );
    let covers = [merged_cover(west), merged_cover(east)];
    let instances: Vec<Instance> = (covers.iter().enumerate())
        .map(|(cell, cover)| Instance {
            hlod: cell,
            material: Some(0),
            matrix: translation([0.0, 0.0, 0.0]),
            cover,
            instanced: false,
            node: cell,
            mesh: 0,
            track: None,
            fallback: None,
        })
        .collect();
    let chain = tree(2);
    let hlod = crate::Hlod::read(Some(&json!({"levels": 4}))).expect("the simple form reads");
    let (world, _, _, failures, _) = built_with(&instances, hlod, |builder| {
        let jobs = prepared(&instances, &chain, builder);
        world_dag(&instances, &chain, builder, jobs)
    })
    .expect("the world");
    assert!(failures.is_empty(), "{failures:?}");
    let border = 4 * n;
    for cell in 0..2 {
        // Per level of the actor of HLOD 0 cell `cell`: its triangles and the corners it draws.
        let mut levels: BTreeMap<usize, (usize, Vec<u32>)> = BTreeMap::new();
        for (slot, cluster) in world.clusters.iter().enumerate() {
            if world.hlod(slot) == cell {
                let level = levels.entry(cluster.level).or_default();
                level.0 += cluster.indices.len() / 3;
                level.1.extend(&cluster.indices);
            }
        }
        let mut held = 0;
        for (&level, (triangles, corners)) in &levels {
            let on = on_line(&world.positions, corners, size);
            println!(
                "cell {cell}'s actor, level {level}: {triangles} triangles, {} of the row's {}",
                on.len(),
                row.len(),
            );
            assert!(
                on.is_subset(&row),
                "cell {cell}, level {level}: a position off the row"
            );
            if *triangles >= border + ROOM {
                assert_eq!(on, row, "cell {cell}, level {level}: {triangles} triangles");
                held += usize::from(level > 0);
            }
        }
        let counts: Vec<(usize, usize)> = levels.iter().map(|(&l, &(t, _))| (l, t)).collect();
        assert!(
            held >= 1,
            "cell {cell}: no level above 0 holds its border: {counts:?}"
        );
    }
}
