//! A world's HLOD rebuilt in the compile cache as its graph materials change: the cell an edit
//! touches alone is built again, every other kept (`hlod/chain/builds/keys/sources.rs`'s
//! `graph_print`, the job's key's `graphImages`), and a rerun whose cells are all kept asks the device
//! nothing, still telling what the job's translation tells; a graph its device left out leaves the
//! product and the cells baking it to be built again (`compiler/cache/reuse_proof.rs`'s
//! `check_graphs`, `hlod/chain/builds/schedule.rs`).
use super::*;

/// The hues of the image `tinted.png` the test graph `tinted` reads, by `x` then `y`.
type Hues = fn(u32, u32) -> [u8; 4];

/// Writes `tinted.png` in `dir`, eight texels a side of `hues`.
fn tinted(dir: &Path, hues: Hues) {
    let picture = image::RgbaImage::from_fn(8, 8, |x, y| image::Rgba(hues(x, y)));
    (picture.save_with_format(dir.join("tinted.png"), image::ImageFormat::Png))
        .expect("the image is written");
}

// Behaviour: two actors far apart, the first drawn by a graph, the second red: compiled once, every
// cell is built; under another key whose cells are all kept, no graph is checked on the device and
// the node the graph freezes is still told; the graph edited — to one reading no image, then to one
// reading an image —, then the image it reads rewritten, the first actor's cell alone is built
// again, each time to an atlas the cache did not hold, every other kept.
#[test]
fn a_graph_edit_rebuilds_the_cell_wearing_it_alone() {
    let dir = scratch("world", "graph-edits");
    let cache = scratch("world", "graph-edits-cache");
    let source = placed(&dir, &[(MATERIAL, WHITE), (TWIN, RED)], (300, "far"));
    tinted(&dir, |x, y| [(x * 30) as u8, (y * 30) as u8, 90, 255]);
    let graph = |name: &str| json!({ MATERIAL: {"graph": crate::tests::graphs::wire(name)} });
    let layers = layers();
    let (first, result) = run(&source, &cache, (&layers, Some(graph("clock"))));
    let (all, none) = cells(&result);
    assert!(
        all >= 2 && none == 0,
        "every cell built: {:?}",
        cells(&result)
    );
    assert_eq!(result["metrics"]["hlodGraphsRead"], 1);
    let mut unworn = graph("clock");
    unworn["Materials/Unworn.mtlx"] = json!({"sky": false});
    let (_, result) = run(&source, &cache, (&layers, Some(unworn)));
    assert_eq!(cells(&result), (0, all), "another key, every cell kept");
    assert_eq!(
        result["metrics"]["hlodGraphsRead"], 0,
        "the device asked nothing"
    );
    let told = &result["worldRoots"]["graphWarnings"][0]["code"];
    assert_eq!(told, "graph-node-frozen", "{}", result["worldRoots"]);
    let mut held = first;
    for (step, name) in [
        ("faded", "faded"),
        ("tinted", "tinted"),
        ("rewritten", "tinted"),
    ] {
        if step == "rewritten" {
            tinted(&dir, |x, y| [(y * 30) as u8, 200, (x * 30) as u8, 255]);
        }
        let (made, result) = run(&source, &cache, (&layers, Some(graph(name))));
        assert_eq!(cells(&result), (1, all - 1), "{step}");
        if step == "rewritten" {
            let known = [
                &result["metrics"]["hlodGraphsRead"],
                &result["metrics"]["hlodGraphsChecked"],
            ];
            assert_eq!(known, [1, 0], "its graph read, known to compile");
        }
        assert!(
            !made.is_subset(&held),
            "{step}: its cell's atlas is another"
        );
        held = made;
    }
    clean([dir, cache]);
}

// Behaviour: the graph's actor in a layer keeping its materials, the other in one baking them: the
// graph edited, no cell is built again — a cell of a layer keeping its materials reads no graph.
#[test]
fn a_graph_edit_rebuilds_no_cell_of_a_layer_keeping_its_materials() {
    let dir = scratch("world", "graph-kept");
    let cache = scratch("world", "graph-kept-cache");
    let source = placed(&dir, &[(MATERIAL, WHITE), (TWIN, RED)], (300, "plain"));
    let graph = |name: &str| json!({ MATERIAL: {"graph": crate::tests::graphs::wire(name)} });
    let layers = layers();
    let (_, result) = run(&source, &cache, (&layers, Some(graph("clock"))));
    let (all, _) = cells(&result);
    let (_, result) = run(&source, &cache, (&layers, Some(graph("faded"))));
    assert_eq!(cells(&result), (0, all), "the graph edited");
    clean([dir, cache]);
}

/// The test graph `clock`, its code for the opaque passes not compiling on the device.
fn broken() -> Value {
    let mut broken = crate::tests::graphs::wire("clock");
    let code = broken["drawn"]["code"]
        .as_str()
        .expect("its code")
        .to_owned();
    broken["drawn"]["code"] = json!(format!("{code}\nfn broken()->f32{{return nope;}}"));
    broken
}

// Behaviour: a graph its device left out leaves the product, and the cell baking it, to be built
// again: compiled again as it was — under its very key —, the folder is not reused, the cell
// baking the graph is built again, every other kept, the graph compiled on the device again —
// a device compiling it would bake it.
#[test]
fn a_cell_baking_a_graph_left_out_is_built_again() {
    let dir = scratch("world", "graph-left-out");
    let cache = scratch("world", "graph-left-out-cache");
    let source = placed(&dir, &[(MATERIAL, WHITE), (TWIN, RED)], (300, "far"));
    let graph = json!({ MATERIAL: {"graph": broken()} });
    let layers = layers();
    let (_, result) = run(&source, &cache, (&layers, Some(graph.clone())));
    let (all, _) = cells(&result);
    assert_eq!(result["worldRoots"]["graphsLeftOut"], json!([MATERIAL]));
    let (_, result) = run(&source, &cache, (&layers, Some(graph)));
    assert_eq!(cells(&result), (1, all - 1), "its cell built again");
    let counted = [
        &result["metrics"]["hlodGraphsRead"],
        &result["metrics"]["hlodGraphsChecked"],
    ];
    assert_eq!(
        counted,
        [1, 1],
        "refused, it is compiled on the device again"
    );
    assert_eq!(result["worldRoots"]["graphsLeftOut"], json!([MATERIAL]));
    clean([dir, cache]);
}

// Behaviour: a graph its device left out, worn by an actor in a layer keeping its materials alone:
// the layer reads no graph, so its cell is kept whatever the device — compiled again under another
// key, no cell is built — and the product, telling nothing of it, names no graph left out.
#[test]
fn a_cell_keeping_its_materials_is_kept_though_its_graph_is_left_out() {
    let dir = scratch("world", "graph-left-out-kept");
    let cache = scratch("world", "graph-left-out-kept-cache");
    let source = placed(&dir, &[(MATERIAL, WHITE), (TWIN, RED)], (300, "plain"));
    let mut graph = json!({ MATERIAL: {"graph": broken()} });
    let layers = layers();
    let (_, result) = run(&source, &cache, (&layers, Some(graph.clone())));
    let (all, _) = cells(&result);
    assert_eq!(
        result["metrics"]["hlodGraphsRead"], 1,
        "checked: a layer bakes"
    );
    assert!(result["worldRoots"].get("graphsLeftOut").is_none());
    graph["Materials/Unworn.mtlx"] = json!({"sky": false});
    let (_, result) = run(&source, &cache, (&layers, Some(graph)));
    assert_eq!(cells(&result), (0, all), "every cell kept");
    clean([dir, cache]);
}
