//! The paged cell index: the cells' records lie in pages beside the tables, whose root has
//! the same bytes whatever the world, and a reused folder proves its cells through those pages.
//! The manifest's root keeps its bytes too, and its primitives are read through index pages.
//!
//! Provenance: the grids of `partition.rs`; the committed open-world cell
//! (`tests/fixtures/openworld-cell`) laid eight by eight, 250 m apart; a synthetic halving tree for
//! the index pages, which a cooked world reaches only past eight pages of records.
use super::partition::{cells, compiled, compiled_full, grid};
use super::*;
use crate::compiler::pages::manifest::{read_manifest, MANIFEST_PAGES};
use crate::compiler::tables::partition::{pages::*, split::halving};
use crate::tests::cache::reuse::compile_with_events;

/// Every file of `directory` whose name starts with `prefix`: its size and its body.
fn files(directory: &Path, prefix: &str) -> Vec<(usize, Value)> {
    let files = fs::read_dir(directory)
        .expect("folder")
        .map(|e| e.expect("entry"));
    let named = files.filter(|entry| entry.file_name().to_string_lossy().starts_with(prefix));
    let read = |entry: fs::DirEntry| fs::read(entry.path()).expect("file");
    let parsed = |b: Vec<u8>| (b.len(), serde_json::from_slice(&b).expect("json"));
    named.map(read).map(parsed).collect()
}

/// The committed open-world cell laid `side` by `side`, compiled at full scope.
fn open_world(side: usize) -> (Options, Value, PathBuf) {
    let folder = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../tests/fixtures/openworld-cell");
    let mut document = read_json(&folder.join("cell.gltf"));
    let cell = document["nodes"].as_array().expect("nodes").clone();
    let mut nodes = Vec::new();
    for at in 0..side * side {
        for mut node in cell.iter().cloned() {
            let moved = |axis: usize, by: usize| {
                node["translation"][axis].as_f64().expect("t") + 250.0 * by as f64
            };
            (node["translation"][0], node["translation"][2]) =
                (json!(moved(0, at % side)), json!(moved(2, at / side)));
            nodes.push(node);
        }
    }
    document["scenes"] = json!([{"nodes": (0..nodes.len()).collect::<Vec<_>>()}]);
    document["nodes"] = json!(nodes);
    let bin = fs::read(folder.join("cell.bin")).expect("bin");
    let (_root, mut options) = gltf_fixture("cell", &document, &bin);
    options.simplification = "none".into();
    compiled_full(options)
}

#[test]
fn the_root_has_one_size_whatever_the_world_and_every_page_its_limit() {
    let worlds = [
        compiled(grid(48, 4.0, 1.0), true),
        compiled(grid(192, 4.0, 1.0), true),
        open_world(8),
    ];
    for (world, source_rank) in [(0, 48 * 48), (1, 192 * 192)] {
        let lamp = worlds[world].1["nodes"]
            .as_array()
            .expect("nodes")
            .iter()
            .find(|node| node["name"] == "lamp")
            .expect("retained lamp");
        assert_eq!(
            lamp["sourceNode"],
            json!(format!("{source_rank:08x}")),
            "partition renumbering retains the original source rank at fixed width"
        );
    }
    let size = |value: &Value| serde_json::to_vec(value).expect("json").len();
    let slots = 1_392; // FORMAT.md, and the index-page root below
    for (options, tables, directory) in &worlds {
        let manifest = fs::read(directory.join(MANIFEST_FILE)).expect("clusters.json");
        assert_eq!(manifest.len(), 1_707, "the manifest's root, FORMAT.md");
        let root = &tables["partition"];
        let paged = json!({"version": root["version"], "pages": root["pages"]});
        assert_eq!(size(&paged), slots, "the root's slots, whatever the world");
        super::partition_rows::assert_root(directory, root);
        let largest = files(directory, "scene-page-")
            .into_iter()
            .map(|(b, _)| b)
            .max();
        assert!(largest <= Some(PAGE_BYTES), "{largest:?} bytes");
        let cell_files = files(directory, "scene-cell-").len();
        assert_eq!(cells(directory).len(), cell_files, "every cell, once");
        super::mesh_pages::assert_mesh_pages(directory, tables);
        fs::remove_dir_all(options.source.parent().expect("root")).expect("cleanup");
    }
    // Sixteen times the area at the same density: the whole tables keep their bytes, the root's
    // lists with them: 2 020 bytes, one mesh placed under the scene and no HLOD named — the
    // scheme's name, the main grid and its name, the box of the content alone (FORMAT.md).
    let (small, large) = (size(&worlds[0].1), size(&worlds[1].1));
    assert_eq!(small, large, "the core does not grow with the world");
    assert_eq!(size(&worlds[0].1["partition"]), 2_020, "the grids' root");
}

#[test]
fn index_pages_list_at_most_the_fan_out_and_give_every_record_back_in_order() {
    let directory = scratch("pages", "index");
    let record = |at| json!({"url": format!("scene-cell-{at}.json"), "sha256": "0".repeat(64), "bytes": at, "parents": [], "meshes": [[0, 1]]});
    let records: Vec<Value> = (0..12_000).map(record).collect();
    let bounds = vec![[0.0, 0.0, 0.0, 1.0, 1.0, 1.0]; records.len()];
    let meshes = MeshSlots::from([(0, vec!["a".repeat(SLOT_WIDTH)])]);
    let tree = halving(0..12_000);
    let root = write_pages(&CELL_PAGES, &tree, &records, &bounds, &meshes, &directory);
    let root = root.expect("pages");
    // The root names every page by its fingerprint: the cell index's pages, each naming its
    // mesh pages, byte for byte.
    let named = hash(&serde_json::to_vec(&root).expect("json"));
    let pages = "85da1a7af24223b9517c58973d1dbc978ab888a0b3282d89f5fc171beb0da547";
    assert_eq!(
        named, pages,
        "the index and region pages of the partition's version"
    );
    let written = files(&directory, "scene-page-");
    let index = written.iter().filter(|(_, page)| page["pages"].is_array());
    assert!(index.count() > 0, "index pages are written");
    let root_bytes = serde_json::to_vec(&root).expect("json").len();
    assert_eq!(
        root_bytes, 1_740,
        "the root of small worlds, index pages under it"
    );
    for (bytes, page) in &written {
        match page["pages"].as_array() {
            Some(slots) => assert!(slots.len() <= FAN_OUT),
            None => assert!(*bytes <= PAGE_BYTES, "a region page of {bytes} bytes"),
        }
        // A region page names the rank of its first cell, which the world roots number it by.
        if let Some(cells) = page["cells"].as_array() {
            let first = page["first"].as_u64().expect("first") as usize;
            for (at, cell) in cells.iter().enumerate() {
                assert_eq!(
                    cell["url"],
                    json!(format!("scene-cell-{}.json", first + at))
                );
            }
        }
    }
    let read = read_records(&directory, &root).expect("records");
    assert_eq!(read, records, "every record, in cell order");
    fs::remove_dir_all(directory).expect("cleanup");
}

#[test]
fn the_manifest_reads_its_primitives_through_an_index_page() {
    let (options, _, directory) = compiled(grid(48, 4.0, 1.0), false);
    let mut root = read_json(&directory.join(MANIFEST_FILE));
    let direct = read_manifest(&directory, &root).expect("pages").manifest;
    let index = json!({"version": MANIFEST_PAGES.version, "pages": root["pages"]});
    root["pages"][0] = json!(write_page(&MANIFEST_PAGES, &directory, &index, &[]).expect("index"));
    let paged = read_manifest(&directory, &root).expect("through the index page");
    assert_eq!(paged.manifest, direct, "every primitive, in order");
    fs::remove_dir_all(options.source.parent().expect("root")).expect("cleanup");
}

#[test]
fn a_reused_folder_proves_its_cells_through_the_pages() {
    let (options, tables, directory) = compiled(grid(48, 4.0, 1.0), false);
    let (_, events) = compile_with_events(&options);
    assert_eq!(events[0]["completed"], 1, "reused whole");
    let slot = tables["partition"]["pages"][0].as_str().expect("slot");
    let page = format!("scene-page-{}.json", &slot[..64]);
    let old = serde_json::to_vec(&json!({"version": 3})).expect("json");
    // A rebuild of the key writes the same mesh pages, whatever it found already built.
    let mesh_pages = || read_json(&directory.join(MANIFEST_FILE))["pages"].clone();
    let built = mesh_pages();
    for (name, bytes, reason) in [
        ("scene-cell-0.json", &b"{}"[..], "scene-cell-0.json"),
        (page.as_str(), b"{}", "is not the page its slot names"),
        ("scene-tables.json", &old, "scene tables of another version"),
    ] {
        let intact = fs::read(directory.join(name)).expect("product");
        fs::write(directory.join(name), bytes).expect("corrupt");
        let (second, events) = compile_with_events(&options);
        assert!(second["reused"].is_null(), "{reason}: not reused");
        let announced = events[0]["reason"].as_str().expect("reason");
        assert!(announced.contains(reason), "{reason}: {announced}");
        let rebuilt = fs::read(directory.join(name)).expect("rebuilt");
        assert_eq!(rebuilt, intact, "{reason}");
        assert_eq!(mesh_pages(), built, "{reason}: the same mesh pages");
    }
    fs::remove_dir_all(options.source.parent().expect("root")).expect("cleanup");
}
