//! A grid of HLOD layers' own (`hlodLayerGrids`, the reference's HLOD setups) in a real compile:
//! the layer it names streams its actors on a grid of its own at its level, published with the
//! sizes the job names beside its level's grid, which the other layers keep; a job naming none
//! publishes the grids it did before.
//!
//! Provenance: the synthetic grid world of `partition.rs`, the fixture triangle placed 6 × 6
//! times, its first ten placements taking the layer "trees" by rule, under a chain of two
//! instanced layers merged by a third.
use super::partition::compiled_full;
use super::world_roots::grid_gltf;
use super::*;

/// The grid world compiled whole under the chain near and trees, instanced, then far, merged,
/// the main grid `grid`: each grid the partition publishes as its cell side, loading range, HLOD
/// level and flags.
fn published_grids(grid: Value) -> Vec<(f64, f64, u32, u32)> {
    let (_root, mut options) = fixture();
    let gltf = grid_gltf(&options, 6);
    write_gltf(&options, &gltf, None);
    options.hlod = crate::Hlod::read(Some(&json!({
        "layers": [
            {"name": "near", "builder": "instanced", "parent": "far"},
            {"name": "trees", "builder": "instanced", "parent": "far"},
            {"name": "far", "builder": "merge"},
        ],
        "default": "near",
        "assign": [{"match": {"node": {"regex": "^rock [0-9]$"}}, "layer": "trees"}],
    })));
    let job = json!({ "partitionGrid": grid });
    options.partition_grid = crate::PartitionGrid::read(job.as_object().expect("a job"));
    let (_options, tables, _directory) = compiled_full(options);
    let words = tables["partition"]["hlod"]["grids"]
        .as_array()
        .expect("grids");
    let float = |word: &str| f64::from_bits(u64::from_str_radix(word, 16).expect("hex"));
    let int = |word: &str| u32::from_str_radix(word, 16).expect("hex");
    (words.iter().map(|word| word.as_str().expect("a grid")))
        .map(|w| {
            (
                float(&w[..16]),
                float(&w[16..32]),
                int(&w[40..48]),
                int(&w[48..]),
            )
        })
        .collect()
}

// Behaviour: the layer an entry names streams on its own grid, the entry's sizes published, its
// actors' files on it; the other instanced layer keeps its level's grid, and far its own level's.
#[test]
fn a_layer_with_a_grid_of_its_own_streams_its_actors_on_it() {
    let plain = published_grids(json!({}));
    let own = published_grids(json!({
        "hlodLayerGrids": [{"layers": ["trees"], "cellSize": 999.0, "loadingRange": 4321.0}],
    }));
    // The main grid, level 0's, level 1's: each the main grid's doubled per level.
    assert_eq!(plain.len(), 3, "{plain:?}");
    assert_eq!(own.len(), 4, "{own:?}");
    assert_eq!(
        (own[0], own[1]),
        (plain[0], plain[1]),
        "the main grid and level 0's"
    );
    assert_eq!(own[3], plain[2], "level 1's");
    let (cell, range, level, flags) = own[2];
    assert_eq!(
        (cell, range, level),
        (999.0, 4321.0, 0),
        "the trees' own, at their level"
    );
    assert_eq!(flags & 2, 2, "their HLOD 0 cells' files stream on it");
    assert_eq!(own[1].3 & 2, 2, "the near layer's on its level's grid");
}
