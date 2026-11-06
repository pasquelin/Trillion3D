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
