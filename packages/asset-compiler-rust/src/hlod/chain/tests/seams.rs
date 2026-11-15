//! Two tiles of one surface in two HLOD 0 cells side by side, as the city's far field lays its
//! terrain: the actors the merged layer makes of their cells, each built apart, meet along one row
//! of vertices at every level of their DAGs — the border a cut made of each actor's mesh kept as
//! its source's is (`dag::cut_border`); and a cell of many tiles keeps the row along its own face.
use super::super::builds::world_dag;
use super::*;
use std::collections::{BTreeMap, BTreeSet};
use trillion3d_geometry::testing::{on_line, sphere, tile};
use trillion3d_page_codec::edges::position_key;

/// Under the simple form, the actors of two HLOD 0 cells side by side, one tile each, the west
/// cell holding `beside` too, merged with its tile: each actor's DAG uses at every level, the roots
/// too, every vertex of the row the tiles meet along, at its position bit for bit, and no position
/// off it; its triangles per level printed (`--nocapture`).
fn tiles_meet_along_one_row(beside: Option<&SourceCover>) {
    let (n, size) = (16, 12.0);
    let (west, east) = (tile(n, size, 0.0), tile(n, size, size));
    let row = on_line(&west.0, &west.1, size);
    assert_eq!(
        on_line(&east.0, &east.1, size),
        row,
        "the tiles meet along one row"
    );
    let covers = [merged_cover(west), merged_cover(east)];
    let placed = |hlod: usize, cover, at: [f64; 3], mesh: u64| Instance {
        hlod,
        material: Some(0),
        matrix: translation(at),
        cover,
        instanced: false,
        node: hlod + 2 * mesh as usize,
        mesh,
        track: None,
        follow: None,
        fallback: None,
    };
    let mut instances: Vec<Instance> = (covers.iter().enumerate())
        .map(|(cell, cover)| placed(cell, cover, [0.0; 3], 0))
        .collect();
    instances.extend(beside.map(|cover| placed(0, cover, [12.6, 2.0, 6.0], 1)));
    let chain = tree(2);
    let hlod = crate::Hlod::read(Some(&json!({"levels": 4}))).expect("the simple form reads");
    let (world, _, _, failures, _) = built_with(&instances, hlod, |builder| {
        let jobs = prepared(&instances, &chain, builder);
        world_dag(&instances, &chain, builder, jobs)
    })
    .expect("the world");
    assert!(failures.is_empty(), "{failures:?}");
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
        for (&level, (triangles, corners)) in &levels {
            let on = on_line(&world.positions, corners, size);
            println!(
                "cell {cell}'s actor, level {level}: {triangles} triangles, {} of the row's {}",
                on.len(),
                row.len(),
            );
            assert_eq!(on, row, "cell {cell}, level {level}: {triangles} triangles");
        }
        let counts: Vec<(usize, usize)> = levels.iter().map(|(&l, &(t, _))| (l, t)).collect();
        let coarser = levels.keys().any(|&level| level > 0);
        assert!(
            coarser,
            "cell {cell}: a level the actor's DAG made: {counts:?}"
        );
    }
}

// Behaviour: the actors of two HLOD 0 cells side by side, one tile each, meet along one row at
// every level of their DAGs, the roots too, the heights equal on both sides: no crack opens between
// the cells, whatever level each actor draws. Mutant: the actor's DAG leaving the border a cut made
// free (`dag::cut_border` finding none for its pieces, `builds.rs`) thins the row on each side alone
// from the actor's first level, and this fails.
#[test]
fn the_actors_of_two_tiles_side_by_side_meet_along_one_row_at_every_level() {
    tiles_meet_along_one_row(None);
}

// Behaviour: the west cell holding a stone beside its tile that reaches 1.6 m past the row, merged
// into its actor, the two actors still meet along that row at every level: the border a cut made
// is read on each source's own box. It was read on the merged mesh's box, which the stone carried
// past the row: the west actor thinned it alone, the crack back between the cells. Mutant: the
// merged mesh one piece (`Flat::pieces`, `merge::sections`' pieces left empty) thins the west
// actor's row from its first level, and this fails.
#[test]
fn a_tile_merged_beside_an_object_reaching_past_its_edge_still_meets_its_neighbour() {
    let stone = merged_cover(sphere(8, 1.0));
    tiles_meet_along_one_row(Some(&stone));
}

/// The tiles along a cell's side, each `QUADS` quads a side and `SIZE` metres wide: ten, each a
/// tenth of the mesh they merge into — under the eighth a piece's own box must span to be cut.
const TILES: usize = 10;
const QUADS: usize = 8;
const SIZE: f32 = 4.0;

/// The positions of the corners of `indices` over `positions` on the cell's north face, `z` at
/// `SIZE`, as bits the way the engine keys a position (`position_key`: `-0` written as `+0`) — the
/// first tile's corner on that face stands at a height of `-0`, which a placement writes `+0`.
fn on_north(positions: &[f32], indices: &[u32]) -> BTreeSet<[u32; 3]> {
    (indices.iter())
        .map(|&v| position_key(positions, v))
        .filter(|key| f32::from_bits(key[2]) == SIZE)
        .collect()
}

// Behaviour: one HLOD 0 cell of `TILES` tiles along x, a stone reaching past its north face, every
// actor of its chain merging them: each level of each actor's DAG, the roots too, draws every
// position of the row the tiles lie along that face, at its position bit for bit as the engine keys
// it (`on_north`) — the row its neighbour's actor meets it along. A tile a tenth of the mesh holds
// no cut on its own box, and the stone carries the mesh's box past the row: only the cell's box,
// whose face it lies on, holds it (`HlodNode::cell`, `dag::cut_border`). Mutant: the merged
// actor's DAG given no cell (`build`'s `cell: None`, as it was) frees the row, its levels thin it,
// each actor its own way, the crack back at a distance, and this fails.
#[test]
fn a_cell_of_many_tiles_keeps_the_row_along_its_face_past_an_object_reaching_over_it() {
    let tiles: Vec<(Vec<f32>, Vec<u32>)> = (0..TILES)
        .map(|k| tile(QUADS, SIZE, k as f32 * SIZE))
        .collect();
    let row: BTreeSet<[u32; 3]> = tiles.iter().flat_map(|t| on_north(&t.0, &t.1)).collect();
    assert_eq!(row.len(), TILES * QUADS + 1, "the tiles' north row");
    let mut covers: Vec<SourceCover> = tiles.into_iter().map(merged_cover).collect();
    covers.push(merged_cover(sphere(8, 1.0)));
    let stone = [f64::from(SIZE) * 5.0, 0.0, f64::from(SIZE) + 0.3];
    let instances: Vec<Instance> = (covers.iter().enumerate())
        .map(|(k, cover)| Instance {
            hlod: 0,
            material: Some(0),
            matrix: translation(if k < TILES { [0.0; 3] } else { stone }),
            cover,
            instanced: false,
            node: k,
            mesh: k as u64,
            track: None,
            follow: None,
            fallback: None,
        })
        .collect();
    let mut chain = tree(1);
    let reach = f64::from(SIZE) * TILES as f64;
    for node in &mut chain {
        node.cell = [0.0, -1e10, 0.0, reach, 1e10, f64::from(SIZE)];
    }
    let hlod = crate::Hlod::read(Some(&json!({"levels": 4}))).expect("the simple form reads");
    let (world, _, _, failures, _) = built_with(&instances, hlod, |builder| {
        let jobs = prepared(&instances, &chain, builder);
        world_dag(&instances, &chain, builder, jobs)
    })
    .expect("the world");
    assert!(failures.is_empty(), "{failures:?}");
    // Per actor and level: the corners its clusters draw.
    let mut levels: BTreeMap<(usize, usize), Vec<u32>> = BTreeMap::new();
    for (slot, cluster) in world.clusters.iter().enumerate() {
        let level = levels.entry((world.hlod(slot), cluster.level)).or_default();
        level.extend(&cluster.indices);
    }
    let climbs = levels.keys().any(|&(cell, level)| cell == 0 && level > 0);
    assert!(climbs, "the HLOD 0 actor's DAG climbs");
    for (&(cell, level), corners) in &levels {
        let drawn = on_north(&world.positions, corners);
        let missing = row.difference(&drawn).count();
        assert_eq!(missing, 0, "cell {cell}'s actor, level {level}");
    }
}
