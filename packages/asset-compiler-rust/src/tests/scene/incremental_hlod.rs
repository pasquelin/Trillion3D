//! The world's HLOD built incrementally by a compilation: a node of a compiled world moved, the
//! compile in the same cache builds the actors of the cells it lies under alone, every other cell's
//! read from the cache (`hlod/chain/builds/store.rs`), and writes the folder a compile from an
//! empty cache writes, to the byte.
//!
//! Provenance: the synthetic grid world of `world_roots.rs`, the fixture triangle placed 48 × 48
//! times, under three approximated layers (`chain`).
use super::world_roots::grid_gltf;
use super::*;
use crate::tests::fixtures::ATLAS_SIDE;

/// Every file of the key folder `directory`, by name, as its bytes.
fn folder(directory: &Path) -> BTreeMap<String, Vec<u8>> {
    let entries = fs::read_dir(directory).expect("the key folder");
    (entries.map(|entry| entry.expect("an entry").path()))
        .map(|path| {
            let name = path
                .file_name()
                .expect("a name")
                .to_string_lossy()
                .to_string();
            (name, fs::read(&path).expect("a product"))
        })
        .collect()
}

/// The jobs the compile `result` built and those it kept, of its world's every job.
fn cells(result: &Value) -> (u64, u64, usize) {
    let (built, kept) = hlod_cells(result);
    (built, kept, keys(result).len())
}

/// The keys of the jobs of the compile `result`'s world.
fn keys(result: &Value) -> BTreeSet<String> {
    crate::compiler::cache::prune::cell_keys(result)
}

/// Three approximated layers, the first taking the objects: an HLOD 0 actor per main cell, then
/// one level per layer above.
fn chain() -> crate::Hlod {
    let chain = json!({
        "layers": [
            {"name": "hlod0", "builder": "approximate", "parent": "hlod1", "clusterDag": true,
                "textureSize": ATLAS_SIDE},
            {"name": "hlod1", "builder": "approximate", "parent": "hlod2", "cellSize": 512,
                "loadingRange": 1024, "clusterDag": true, "textureSize": ATLAS_SIDE},
            {"name": "hlod2", "builder": "approximate", "spatiallyLoaded": false,
                "clusterDag": true, "textureSize": ATLAS_SIDE}
        ],
        "default": "hlod0"
    });
    crate::Hlod::read(Some(&chain)).expect("the chain reads")
}

// Behaviour: compiled once, every cell is built; a node raised half a metre in place, the compile
// builds the one cell of each level it lies under, keeps every other, and writes every file of its
// folder as a compile of the moved world from an empty cache does; the cells the moved world no
// longer reads are pruned; compiled again under another key, every cell is kept.
#[test]
fn a_moved_node_rebuilds_its_cells_alone_and_writes_a_full_compiles_folder() {
    let (root, mut options) = fixture();
    let mut gltf = grid_gltf(&options, 48);
    write_gltf(&options, &gltf, None);
    options.scope = "full".into();
    options.simplification = "qem-endpoints".into();
    options.hlod = Ok(chain());
    let first = compile(&options, |_| {}).expect("compile");
    let (built, kept, jobs) = cells(&first);
    // One job a cell, one actor a job: the levels building actors are the cells over one node.
    let actors = first["worldRoots"]["actors"].as_array().expect("actors");
    let levels = actors
        .iter()
        .filter(|count| count.as_u64() > Some(0))
        .count();
    assert!(jobs > levels, "several cells: {}", first["worldRoots"]);
    assert_eq!((built, kept), (jobs as u64, 0));
    gltf["nodes"][100]["translation"][1] = json!(0.5);
    write_gltf(&options, &gltf, None);
    let moved = compile(&options, |_| {}).expect("compile");
    let levels = levels as u64;
    assert_eq!(cells(&moved), (levels, jobs as u64 - levels, jobs));
    let derived = crate::support::derived::Derived::new(&options.cache);
    let stored = |key: &String| derived.get(crate::hlod::chain::HLOD_CELL_KIND, key);
    let (before, after) = (keys(&first), keys(&moved));
    let old: Vec<&String> = before.difference(&after).collect();
    assert_eq!(
        old.len() as u64,
        levels,
        "the moved node's cells had other keys"
    );
    assert!(old.into_iter().all(|key| stored(key).is_none()), "pruned");
    assert!(after.iter().all(|key| stored(key).is_some()), "kept");
    let full_options = Options {
        cache: root.join("cache-full"),
        ..options.clone()
    };
    let full = compile(&full_options, |_| {}).expect("compile");
    assert_eq!(cells(&full), (jobs as u64, 0, jobs));
    assert_eq!(moved["key"], full["key"]);
    let key = moved["key"].as_str().expect("key");
    let incremental = folder(&options.key_directory(key));
    let whole = folder(&full_options.key_directory(key));
    assert_eq!(
        incremental.keys().collect::<Vec<_>>(),
        whole.keys().collect::<Vec<_>>()
    );
    for (name, bytes) in &incremental {
        assert!(bytes == &whole[name], "{name} differs");
    }
    // Another resource base compiles the world again whole, under another key, and keeps every
    // cell: the stage builds none and reads no texture of the scene.
    let elsewhere = Options {
        resource_base: "/elsewhere/".into(),
        ..options.clone()
    };
    let again = compile(&elsewhere, |_| {}).expect("compile");
    assert_ne!(again["key"], moved["key"]);
    assert_eq!(cells(&again), (0, jobs as u64, jobs));
}
