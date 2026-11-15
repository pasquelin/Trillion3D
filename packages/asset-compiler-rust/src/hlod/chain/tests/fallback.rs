//! The `lowest` LOD a merged layer takes of a source: its fallback mesh
//! (`hlod::flatten::merge::fallback`, by its `RELATIVE_ERROR`, `AT_LEAST`, `OVERSHOOT` and
//! `LIMIT`). On generated plates.
use super::attributes::plate_attributes;
use super::plate;
use crate::dag::{build_dag, DagAttributes, DagStrategy, Grown};
use crate::hlod::chain::{Instance, SourceCover};
use crate::hlod::flatten::merge::{merged, Taken};
use crate::simplify::SolveRules;
use crate::HlodLodSelection;
use std::collections::BTreeSet;
use trillion3d_geometry::testing::{on_line, tile};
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
    let parts = merged(&[instance], &[0], (cut, None));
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
    let (west, east) = (tile(n, size, 0.0), tile(n, size, size));
    let row = on_line(&west.0, &west.1, size);
    assert_eq!(row.len(), n + 1, "the source's row");
    assert_eq!(
        on_line(&east.0, &east.1, size),
        row,
        "the sources meet along one row"
    );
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
