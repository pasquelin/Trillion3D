use super::*;
use serde_json::json;

/// The partition `job` names.
fn read(job: Value) -> std::result::Result<PartitionGrid, String> {
    PartitionGrid::read(job.as_object().expect("a job"))
}

#[test]
fn a_main_grid_has_grids_for_the_layers_it_lists_and_for_those_alone() {
    let hlod = crate::tests::fixtures::hlod_chain();
    let job = json!({"partitionGrids": [{}, {"name": "far", "hlodLayers": ["hlod0"]}]});
    let grid = read(job).expect("reads");
    assert_eq!(grid.hlod_layer_refusal(&hlod), None);
    let levels = hlod.levels([0]);
    let grids = Grids::of((&hlod, &levels, &grid), &[0.0; 6], [0, 1].into_iter());
    // The first grid lists every layer: hlod0 to hlod2 have grids, hlod3 is not spatially
    // loaded. The second lists hlod0 alone.
    assert_eq!(grids.list.len(), 2 + 3 + 1);
    let on = |main, layer| {
        grids
            .place(main, layer, &[1.0, 0.0, 1.0, 2.0, 1.0, 2.0])
            .is_some()
    };
    assert_eq!(
        [0, 1, 2, 3].map(|layer| on(0, layer)),
        [true, true, true, false]
    );
    assert_eq!(
        [0, 1, 2, 3].map(|layer| on(1, layer)),
        [true, false, false, false]
    );
}

#[test]
fn a_grid_of_layers_own_streams_its_layers_at_their_level_its_sizes_else_the_levels() {
    let chain = json!({"layers": [
        {"name": "near", "builder": "instanced", "parent": "far"},
        {"name": "trees", "builder": "instanced", "parent": "far"},
        {"name": "rocks", "builder": "instanced", "parent": "far"},
        {"name": "far", "builder": "approximate"},
    ], "default": "near"});
    let hlod = Hlod::read(Some(&chain)).expect("the chain reads");
    let job = json!({"partitionGrid": {"cellSize": 100, "loadingRange": 200,
        "hlodGrids": [{"cellSize": 300, "loadingRange": 350}],
        "hlodLayerGrids": [{"layers": ["trees", "rocks"], "loadingRange": 900}]}});
    let grid = read(job).expect("reads");
    assert_eq!(grid.hlod_layer_refusal(&hlod), None);
    let levels = hlod.levels([0, 1, 2]);
    let grids = Grids::of((&hlod, &levels, &grid), &[0.0; 6], [0].into_iter());
    let on = |layer| {
        grids
            .place(0, layer, &[1.0, 0.0, 1.0, 2.0, 1.0, 2.0])
            .map(|(g, _)| g)
    };
    // The main grid, near's level grid, the trees' and rocks' own at level 0, far's level 1.
    assert_eq!([0, 1, 2, 3].map(on), [Some(1), Some(2), Some(2), Some(3)]);
    let sizes = |at: usize| {
        (
            grids.list[at].grid.cell(),
            grids.list[at].range,
            grids.list[at].level,
        )
    };
    assert_eq!(sizes(1), (300.0, 350.0, 0), "the level\'s, from hlodGrids");
    assert_eq!(
        sizes(2),
        (300.0, 900.0, 0),
        "its own range, its level's cell"
    );
    assert_eq!(sizes(3), (400.0, 800.0, 1));
    assert_eq!(grids.list.len(), 4);
}

// Behaviour: under `hashSet` a layer naming its cell side and loading range streams on a grid of
// those sizes at its level, as the reference's HLOD layer does; each size an entry of
// `hlodLayerGrids`, then the level's `hlodGrids`, names first; a layer naming none keeps the main
// grid's doubled; layers of one level naming the same sizes share their grid.
#[test]
fn a_layer_naming_its_grid_streams_on_it_under_hash_set() {
    let chain = json!({"layers": [
        {"name": "near", "builder": "instanced", "parent": "mid"},
        {"name": "trees", "builder": "instanced", "parent": "mid", "cellSize": 64,
            "loadingRange": 300},
        {"name": "rocks", "builder": "instanced", "parent": "mid", "cellSize": 64,
            "loadingRange": 300},
        {"name": "mid", "builder": "merge", "parent": "far", "loadingRange": 5000},
        {"name": "far", "builder": "merge", "cellSize": 2000, "loadingRange": 9000},
    ], "default": "near"});
    let hlod = Hlod::read(Some(&chain)).expect("the chain reads");
    assert_eq!(hlod.layers[0].cell_size, None, "a size not named is none");
    let levels = hlod.levels([0, 1, 2]);
    let placed = |grid: Value| {
        let grid = read(json!({"partitionGrid": grid})).expect("reads");
        let grids = Grids::of((&hlod, &levels, &grid), &[0.0; 6], [0].into_iter());
        let bounds = [1.0, 0.0, 1.0, 2.0, 1.0, 2.0];
        let on = |layer| grids.place(0, layer, &bounds).map(|(g, _)| g);
        let sizes = |g: &GridSpec| (g.grid.cell(), g.range, g.level);
        let listed: Vec<_> = grids.list.iter().map(sizes).collect();
        ([0, 1, 2, 3, 4].map(on), listed)
    };
    let main = json!({"cellSize": 100, "loadingRange": 200,
        "hlodGrids": [null, null, {"loadingRange": 7000}]});
    let (on, listed) = placed(main.clone());
    // trees and rocks share their own sizes, near the main grid's doubled; mid its range, far its
    // cell and its level's range from hlodGrids.
    assert_eq!(on, [Some(2), Some(1), Some(1), Some(3), Some(4)]);
    let expected = [
        (100.0, 200.0, 0),
        (64.0, 300.0, 0),
        (200.0, 400.0, 0),
        (400.0, 5000.0, 1),
        (2000.0, 7000.0, 2),
    ];
    assert_eq!(listed, expected);
    // An entry naming rocks gives it its cell side; its range stays the layer's.
    let mut own = main;
    own["hlodLayerGrids"] = json!([{"layers": ["rocks"], "cellSize": 32}]);
    let (on, listed) = placed(own);
    assert_eq!(on, [Some(2), Some(1), Some(3), Some(4), Some(5)]);
    assert_eq!(listed[3], (32.0, 300.0, 0));
}

// Behaviour: the simple form names no layer's size under `hashSet`: whatever its main grid, its
// levels stream on the main grid's doubled, as they did, under the key they had (what it named);
// the same layers written out stream on the sizes they name, under another key there, the one
// they had under `spatialHash`, which read them already.
#[test]
fn the_simple_form_keeps_the_main_grids_doubled_and_its_cache_key() {
    use crate::compiler::cache::identity::hlod_identity;
    let simple = Hlod::read(Some(&json!({"levels": 3}))).expect("reads");
    let written = Hlod::read(Some(&simple.named)).expect("reads");
    let main = json!({"partitionGrid": {"cellSize": 100, "loadingRange": 300}});
    let grid = read(main.clone()).expect("reads");
    let sizes = |hlod: &Hlod| {
        let levels = hlod.levels([0]);
        let grids = Grids::of((hlod, &levels, &grid), &[0.0; 6], [0].into_iter());
        (grids.list.iter())
            .map(|g| (g.grid.cell(), g.range))
            .collect::<Vec<_>>()
    };
    let doubled = [
        (100.0, 300.0),
        (200.0, 600.0),
        (400.0, 1200.0),
        (800.0, 2400.0),
    ];
    assert_eq!(sizes(&simple), doubled);
    let named = [
        (100.0, 300.0),
        (256.0, 512.0),
        (512.0, 1024.0),
        (1024.0, 2048.0),
    ];
    assert_eq!(sizes(&written), named);
    let key = |hlod: &Hlod, job: &Value| {
        let none = std::path::PathBuf::new();
        let mut o = crate::tests::fixtures::options(none.clone(), none);
        o.hlod = Ok(hlod.clone());
        o.partition_grid = read(job.clone());
        hlod_identity(&o)
    };
    assert_eq!(key(&simple, &main), simple.named, "the key it had");
    assert_ne!(key(&written, &main), simple.named, "another product");
    let square = json!({"partitionScheme": "spatialHash"});
    assert_eq!(key(&written, &square), simple.named);
}

#[test]
fn a_grid_of_layers_own_naming_a_layer_wrongly_refuses_the_job() {
    let hlod = crate::tests::fixtures::hlod_chain();
    let refusal = |grid: Value| {
        read(json!({"partitionGrid": grid}))
            .and_then(|grid| grid.hlod_layer_refusal(&hlod).map_or(Ok(()), Err))
    };
    let unknown = refusal(json!({"hlodLayerGrids": [{"layers": ["nowhere"]}]}));
    assert!(unknown
        .expect_err("refused")
        .contains("hlodLayerGrids names \"nowhere\", which no layer"));
    let left = refusal(json!({"hlodLayers": ["hlod0"], "hlodLayerGrids": [{"layers": ["hlod1"]}]}));
    assert!(left
        .expect_err("refused")
        .contains("which hlodLayers leaves out"));
    // hlod3 builds actors always loaded: a grid of its own would stream none.
    let still = refusal(json!({"hlodLayerGrids": [{"layers": ["hlod3"]}]}));
    assert!(still
        .expect_err("refused")
        .contains("hlodLayerGrids names \"hlod3\", which is not spatially loaded"));
    let listed = refusal(json!({"hlodLayers": ["hlod0", "hlod3"]}));
    assert_eq!(
        listed,
        Ok(()),
        "a list may name it: its actors are built, always loaded"
    );
    let twice = refusal(json!({"hlodLayerGrids": [{"layers": ["hlod1"]}, {"layers": ["hlod1"]}]}));
    assert!(twice
        .expect_err("refused")
        .contains("hlodLayerGrids[1].layers names \"hlod1\", which an entry names already"));
    for (grid, says) in [
        (json!([{"layers": []}]), "one layer name or more, got []"),
        (
            json!([{"cellSize": 4}]),
            "one layer name or more, got nothing",
        ),
        (
            json!([null]),
            "hlodLayerGrids[0] must be an object of layers, cellSize, loadingRange",
        ),
        (
            json!([{"layers": ["hlod1"], "size": 4}]),
            "hlodLayerGrids[0] has no field size",
        ),
        (
            json!([{"layers": ["hlod1"], "cellSize": 0}]),
            "hlodLayerGrids[0].cellSize",
        ),
        (
            json!({"layers": ["hlod1"]}),
            "hlodLayerGrids must be an array",
        ),
    ] {
        let refused = refusal(json!({"hlodLayerGrids": grid})).expect_err("refused");
        assert!(refused.contains(says), "{refused}");
    }
    let square = json!({"partitionScheme": "spatialHash",
        "partitionGrid": {"hlodLayerGrids": [{"layers": ["hlod1"]}]}});
    assert!(read(square).expect_err("refused").contains("hashSet alone"));
    assert_eq!(
        refusal(json!({"hlodLayerGrids": [{"layers": ["hlod1", "hlod2"]}]})),
        Ok(())
    );
}

#[test]
fn a_layer_no_job_layer_bears_or_a_square_scheme_refuses_the_list() {
    let hlod = crate::tests::fixtures::hlod_chain();
    let wrong = read(json!({"partitionGrid": {"hlodLayers": ["nowhere"]}})).expect("reads");
    let refusal = wrong.hlod_layer_refusal(&hlod).expect("refused");
    assert!(
        refusal.contains("partitionGrid") && refusal.contains("nowhere"),
        "{refusal}"
    );
    let square = json!({"partitionScheme": "spatialHash", "partitionGrid": {"hlodLayers": []}});
    assert!(read(square).expect_err("refused").contains("hashSet alone"));
    assert!(read(json!({"partitionGrid": {"hlodLayers": [3]}})).is_err());
}

// Behaviour: each grid has the name a streaming source targets it by, as the reference names its
// runtime grids: a main grid the job's; under `hashSet` an HLOD grid its main grid's and its first
// layer's (`main:layer`); under `spatialHash` `HLOD<level>_<cell side>m_<loading range>m`.
#[test]
fn each_grid_is_named_as_the_reference_names_its_runtime_grid() {
    let chain = json!({"layers": [
        {"name": "near", "builder": "instanced", "parent": "far"},
        {"name": "trees", "builder": "instanced", "parent": "far"},
        {"name": "rocks", "builder": "instanced", "parent": "far"},
        {"name": "far", "builder": "approximate"},
    ], "default": "near"});
    let hlod = Hlod::read(Some(&chain)).expect("the chain reads");
    let levels = hlod.levels([0, 1, 2]);
    let job = json!({"partitionGrid": {"cellSize": 100, "loadingRange": 200,
        "hlodLayerGrids": [{"layers": ["trees", "rocks"], "loadingRange": 900}]}});
    let grid = read(job).expect("reads");
    let grids = Grids::of((&hlod, &levels, &grid), &[0.0; 6], [0].into_iter());
    let loose = [
        "MainPartition",
        "MainPartition:near",
        "MainPartition:trees",
        "MainPartition:far",
    ];
    assert_eq!(grids.names, loose);
    let square = json!({"partitionScheme": "spatialHash", "partitionGrids": [{"name": "City"}]});
    let grid = read(square).expect("reads");
    let grids = Grids::of((&hlod, &levels, &grid), &[0.0; 6], [0].into_iter());
    assert_eq!(grids.names.len(), grids.list.len());
    assert_eq!(grids.names[0], "City");
    let named = |at: usize| {
        let g = &grids.list[at];
        format!("HLOD{}_{}m_{}m", g.level, g.grid.cell(), g.range)
    };
    assert!((1..grids.list.len()).all(|at| grids.names[at] == named(at)));
    assert!(grids.list.len() > 1, "the layers have square grids");
}
