//! The `lowest` LOD a merged layer takes of a source: its fallback mesh
//! (`hlod::flatten::merge::fallback`, by its `RELATIVE_ERROR`, `AT_LEAST`, `OVERSHOOT` and
//! `LIMIT`), and how far it stands off its source, which the actors merging it record. On
//! generated plates and a district's facade.
use super::super::builds::world_dag;
use super::attributes::plate_attributes;
use super::{built_with, merged_levels, plate, prepared, tree};
use crate::dag::{build_dag, DagAttributes, DagStrategy, Grown};
use crate::hlod::chain::{Instance, SourceCover};
use crate::hlod::flatten::merge::{merged, Taken};
use crate::physics_cook::hausdorff::reference::distance;
use crate::simplify::SolveRules;
use crate::HlodLodSelection;
use serde_json::json;
use std::collections::{BTreeMap, BTreeSet};
use trillion3d_geometry::testing::boxes::{cuboid, windows, Faced};
use trillion3d_geometry::testing::{on_line, sphere, tile, two_tiles};
use trillion3d_math::matrix::translation;
use trillion3d_math::vector::vecn::length;
use trillion3d_page_codec::encode::Attribute;
use trillion3d_page_codec::{FLAG_NORMAL, FLAG_UV};

/// The cover of `positions` and `indices` carrying `carried`, its fallback asked for.
fn cover(positions: &[f32], indices: &[u32], carried: &[Attribute]) -> SourceCover {
    let refs: Vec<&Attribute> = carried.iter().collect();
    let attributes = DagAttributes { carried: &refs };
    let strategy = DagStrategy::QemEndpoints;
    let built = build_dag(positions, attributes, indices, strategy, &|| Ok(())).expect("dag");
    let (dag, grown) = ((&built.clusters[..], &built.groups[..]), built.grown);
    let (pos, carried) = Grown::arrays(&grown, positions, attributes);
    let taken = Taken {
        calculate: None,
        lowest: true,
    };
    let asked = Some((taken, SolveRules::default()));
    SourceCover::of(dag, (pos, &carried), asked).expect("cover")
}

/// The geometry a merged layer takes of `cover` at its `lowest` LOD, placed where it lies.
fn lowest(cover: &SourceCover) -> crate::hlod::flatten::merge::Geometry {
    let instance = Instance {
        hlod: 0,
        material: Some(0),
        matrix: translation([0.0, 0.0, 0.0]),
        cover,
        instanced: false,
        node: 0,
        mesh: 0,
        track: None,
        follow: None,
        fallback: None,
    };
    let cut = (HlodLodSelection::Lowest, 0.25);
    let (parts, _) = merged(&[instance], &[0], (cut, None));
    parts.into_iter().next().expect("a part").geometry
}

// Behaviour: a source of at most 256 triangles is under the simplification's limit: its fallback
// is the source, one cluster or two.
#[test]
fn a_source_of_at_most_256_triangles_is_its_own_fallback() {
    for n in [8, 11] {
        let (positions, indices) = plate(n, 4.0, false);
        let (_, _, taken) = lowest(&cover(&positions, &indices, &[]));
        assert_eq!(taken.len(), indices.len(), "a plate of {n} × {n} quads");
    }
}

// Behaviour: a denser source is simplified: its fallback holds fewer triangles than it, never
// under the 64 the cut asks.
#[test]
fn the_fallback_of_a_dense_source_is_simplified() {
    let (positions, indices) = plate(40, 12.0, false);
    let (_, _, taken) = lowest(&cover(&positions, &indices, &[]));
    let kept = taken.len() / 3;
    assert!(kept >= 64, "{kept} triangles");
    assert!(kept < indices.len() / 3, "{kept} triangles");
}

// Behaviour: the fallback carries every attribute its source carries, one value set on each of its
// vertices, the normals unit.
#[test]
fn a_fallback_carries_every_attribute_of_its_source_on_each_vertex() {
    let size = 12.0;
    let (positions, indices) = plate(40, size, false);
    let carried = plate_attributes(&positions, &indices, size);
    let (placed, attributes, taken) = lowest(&cover(&positions, &indices, &carried));
    assert!(taken.len() < indices.len());
    for flag in [FLAG_NORMAL, FLAG_UV] {
        let held = attributes
            .iter()
            .find(|a| a.flag == flag)
            .expect("attribute");
        assert_eq!(
            held.values.len(),
            placed.len() / 3 * held.width,
            "flag {flag}"
        );
    }
    let normals = attributes
        .iter()
        .find(|a| a.flag == FLAG_NORMAL)
        .expect("normals");
    for normal in normals.values.as_chunks::<3>().0 {
        assert!((length(*normal) - 1.0).abs() < 1e-3, "{normal:?}");
    }
}

// Behaviour: two tiles side by side, as the city's far field lays its terrain — 2048 triangles,
// 128 border edges each —, each simplified apart into its fallback, keep the row of vertices they
// meet along — every one of their source's, at its position bit for bit, the heights equal on both
// sides —, so no crack opens between them; inside, each is simplified. Mutant: the fallback's
// region locking nothing (`&|_| false`, as it did) moves and thins the row on each side alone, and
// this fails; so does its DAG's levels leaving it free (`dag::cut_border` finding none), the cut
// the fallback starts from already thinned.
#[test]
fn two_tiles_simplified_apart_keep_the_border_they_meet_along() {
    let (n, size) = (32, 12.0);
    let (west, east, row) = two_tiles(n, size);
    let (west_placed, _, west_taken) = lowest(&cover(&west.0, &west.1, &[]));
    let (east_placed, _, east_taken) = lowest(&cover(&east.0, &east.1, &[]));
    assert!(west_taken.len() < west.1.len(), "the west tile simplified");
    assert!(east_taken.len() < east.1.len(), "the east tile simplified");
    assert_eq!(
        on_line(&west_placed, &west_taken, size),
        row,
        "the west tile's border"
    );
    assert_eq!(
        on_line(&east_placed, &east_taken, size),
        row,
        "the east tile's border"
    );
}

// Behaviour: a tile of 80 quads a side lying flat — 320 positions on its rim, the border a cut
// made, more than the 256 triangles the fallback's simplification stops at can draw, and every
// collapse inside it costing nothing — keeps its whole rim in its fallback: the simplification
// stops at the triangles that hold it (`HeldCut::triangles`), and one that thinned it is not
// taken. Mutant: the fallback as it was — stopped at `LIMIT` alone, its solve taken unchecked —
// merges the rim's locked positions down to 256 triangles, each tile's fallback thinning the row
// it shares its own way, and this fails.
#[test]
fn a_flat_tile_of_80_quads_a_side_keeps_its_whole_rim_in_its_fallback() {
    let (n, size) = (80, 12.0);
    let (mut positions, indices) = tile(n, size, 0.0);
    for p in positions.as_chunks_mut::<3>().0 {
        p[1] = 0.0;
    }
    let bits = |p: &[f32; 3]| p.map(f32::to_bits);
    let on_rim = |p: &&[f32; 3]| [p[0], p[2]].iter().any(|&at| at == 0.0 || at == size);
    let source = positions.as_chunks::<3>().0;
    let rim: BTreeSet<[u32; 3]> = source.iter().filter(on_rim).map(bits).collect();
    assert_eq!(rim.len(), 4 * n, "the source's rim");
    let (placed, _, taken) = lowest(&cover(&positions, &indices, &[]));
    assert!(taken.len() < indices.len(), "the tile simplified");
    let corners = placed.as_chunks::<3>().0;
    let drawn: BTreeSet<[u32; 3]> = taken.iter().map(|&v| bits(&corners[v as usize])).collect();
    let missing = rim.difference(&drawn).count();
    assert_eq!(missing, 0, "positions of the rim its fallback draws not");
}

/// The face of a block of the district (`long-district`), 22 metres across with 18 storeys, one
/// primitive per material, each carrying its faces' normals, its fallback asked for: the block's
/// mass behind the face, its windows' frames and their panes (`windows`).
fn facade() -> Vec<(SourceCover, u64)> {
    let mut mass = Faced::default();
    cuboid([0.0, 31.0, -8.0], [22.0, 62.0, 16.0], &mut mass);
    let frames = windows(22.0, 18, ([1.55, 1.95, 0.06], 0.03));
    let panes = windows(22.0, 18, ([1.3, 1.7, 0.03], 0.07));
    let primitives = [mass, frames, panes].into_iter().zip(0..);
    primitives
        .map(|((positions, values, indices), material)| {
            let normals = Attribute {
                flag: FLAG_NORMAL,
                width: 3,
                values,
            };
            (cover(&positions, &indices, &[normals]), material)
        })
        .collect()
}

/// A stone of 2048 triangles, 2 metres round, on a square 200 metres a side, both of one
/// material, their fallbacks asked for: the stone's simplified (`sphere`), the square's itself.
fn stone_on_square() -> Vec<(SourceCover, u64)> {
    let (stone, stone_indices) = sphere(32, 2.0);
    let square = [
        -100.0, -2.0, -100.0, 100.0, -2.0, -100.0, 100.0, -2.0, 100.0, -100.0, -2.0, 100.0,
    ];
    vec![
        (cover(&stone, &stone_indices, &[]), 0),
        (cover(&square, &[0, 2, 1, 0, 3, 2], &[]), 0),
    ]
}

/// That the actors `hlod` builds of the sources `sources` — each a primitive wearing its material,
/// placed where it lies, under one HLOD 0 cell — record, in every error above their leaves, how
/// far their leaves stand off the sources: the distance measured both ways between the leaves of
/// the actors of a cell, the fallbacks they merge, and the sources' level 0, sampled
/// (`physics_cook::hausdorff`). A leaf's own error stays zero.
fn actors_record_how_far_their_leaves_stand_off(sources: &[(SourceCover, u64)], hlod: crate::Hlod) {
    let instances: Vec<Instance> = (sources.iter().enumerate())
        .map(|(k, (cover, material))| Instance {
            hlod: 0,
            material: Some(*material),
            matrix: translation([0.0, 0.0, 0.0]),
            cover,
            instanced: false,
            node: k,
            mesh: k as u64,
            track: None,
            follow: None,
            fallback: None,
        })
        .collect();
    let chain = tree(1);
    let (world, _, _, failures, _) = built_with(&instances, hlod, |builder| {
        let jobs = prepared(&instances, &chain, builder);
        world_dag(&instances, &chain, builder, jobs)
    })
    .expect("the world");
    assert!(failures.is_empty(), "{failures:?}");
    // The sources' level 0 laid after the world's vertices, where they lie.
    let mut positions = world.positions.clone();
    let mut level0 = Vec::new();
    for (cover, _) in sources {
        let first = (positions.len() / 3) as u32;
        positions.extend_from_slice(&cover.positions);
        level0.extend(cover.indices.iter().map(|&v| v + first));
    }
    let mut leaves: BTreeMap<usize, Vec<u32>> = BTreeMap::new();
    for (slot, cluster) in world.clusters.iter().enumerate() {
        if cluster.source.is_none() {
            let cell = leaves.entry(world.hlod(slot)).or_default();
            cell.extend(&cluster.indices);
        }
    }
    let off: BTreeMap<usize, f64> = (leaves.into_iter())
        .map(|(cell, leaves)| (cell, distance(&positions, &level0, &leaves)))
        .collect();
    assert_eq!(off.len(), 3, "an actor's cell a level: {off:?}");
    assert!(off.values().all(|&off| off > 0.0), "{off:?}");
    let mut climbs = BTreeSet::new();
    for (slot, cluster) in world.clusters.iter().enumerate() {
        let (cell, level) = (world.hlod(slot), cluster.level);
        let off = off[&cell];
        match cluster.source {
            None => assert_eq!(cluster.lod_error, 0.0, "cell {cell}: a leaf's own error"),
            Some(_) => {
                climbs.insert(cell);
                let error = cluster.lod_error;
                assert!(error >= off, "cell {cell}, level {level}: {error} < {off}");
            }
        }
        let parent = cluster.parent_error;
        assert!(parent >= off, "cell {cell}: parent {parent} < {off}");
    }
    assert_eq!(climbs.len(), 3, "every actor's DAG climbs: {climbs:?}");
}

/// A chain of three merged levels taking each source's fallback, each asking its mesh a cluster
/// DAG (`clusterDag`: a merged mesh is drawn whole unless its layer asks one), their materials
/// merged into one atlas when `flat`.
fn climbing(flat: bool) -> crate::Hlod {
    merged_levels(|level| {
        json!({"name": format!("hlod{level}"), "builder": "merge", "lodSelection": "lowest",
            "mergeMaterials": flat, "clusterDag": true})
    })
}

// Behaviour: where its layers ask a cluster DAG — each source's fallback merged, materials and
// all, into one actor a level —, every error an actor's DAG records above its leaves is at least
// how far those
// leaves, the fallbacks, stand off the sources, measured; its leaves' own error zero, as the
// runtime draws a leaf wherever its parent's shows. A stone on a square: the DAG built on the
// fallbacks alone recorded only what simplifying them further cost — the stone halved in a region
// the square's two triangles set — as if the fallbacks were the sources, and the actor's cut took
// a coarser level for exact where the stone's fallback already stood off it. A district's facade
// alike. Mutants: `floored` left uncalled in `chain/builds/built.rs`, or
// `made.flat.deviation = deviation;` left out of `flat_merge` (`chain/builds/actors.rs`), and
// this fails; so does `floored` raising a leaf's own error.
#[test]
fn an_actor_of_merged_fallbacks_records_how_far_they_stand_off_its_sources() {
    for sources in [stone_on_square(), facade()] {
        actors_record_how_far_their_leaves_stand_off(&sources, climbing(true));
    }
}

// Behaviour: merged layers keeping their materials, one actor a material, record it alike: the
// stone on its square, one material, one actor a level. Mutant: the sections' build handed `0.0`
// for `deviation` (`merged_actors`, `chain/builds/actors.rs`), and this fails.
#[test]
fn actors_keeping_their_materials_record_how_far_their_fallbacks_stand_off() {
    actors_record_how_far_their_leaves_stand_off(&stone_on_square(), climbing(false));
}
