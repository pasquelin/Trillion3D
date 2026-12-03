//! The HLOD cells the compile cache keeps (`builds/store.rs`) on the synthetic world: 2 × 2
//! tiles, one HLOD 1 cell per tile, one HLOD 2 cell over them, one HLOD 3 cell on top — six jobs.
//! A build keeping its cells in a cache, then another of an edited world in the same cache, builds
//! what the edit touched alone, and writes the bytes a build from an empty cache writes.
use super::*;
use crate::hlod::chain::builds::{actor_bytes, CellStore, Format, Sources};
use std::path::Path;

/// What a cook made — the world's bundles, table and DAG records, then each actor's bytes (its
/// build, images, field and imprints, `actor_bytes`) — and the jobs it built and kept.
struct Made {
    bytes: Vec<Vec<u8>>,
    built: u64,
    kept: u64,
}

/// Where a cook keeps its cells, how it edits the job's options, and its pool's threads.
type Run<'a> = (&'a Path, &'a dyn Fn(&mut Options), usize);

/// The world of `instances` over `tree` under `hlod`, cooked with its cells kept in `cache` in
/// `format`, the job's options as `edit` leaves them, on a pool of `threads` threads.
fn kept(
    (instances, tree): (&[Instance], &[HlodNode]),
    (hlod, format): (crate::Hlod, Format),
    (cache, edit, threads): Run,
) -> Made {
    let mut o = crate::tests::fixtures::options(cache.to_path_buf(), cache.to_path_buf());
    o.hlod = Ok(hlod.clone());
    edit(&mut o);
    let materials: BTreeSet<Option<u64>> = instances.iter().map(|i| i.material).collect();
    let source = (&json!({}), &[][..], Path::new("."));
    let pool = rayon::ThreadPoolBuilder::new().num_threads(threads).build();
    let pool = pool.expect("a pool");
    let (cooked, actors) = pool
        .install(|| {
            let library = crate::hlod::flatten::Library::new(source, &materials, (&o, 0))?;
            let classes = crate::hlod::flatten::merge::classes(source.0, &materials, (&[], &[]));
            let sources = Sources::of(&o, source, (&materials, [&classes; 2], &[]))?;
            let store = CellStore::new(cache, (format, sources), &[]);
            let cells = Some(&store);
            cooked_by(
                instances,
                tree,
                &builder((&library, &classes), (&o, &hlod), cells),
            )
        })
        .expect("the world cooks");
    let metrics = &cooked.report["metrics"];
    let count = |name: &str| metrics[name].as_u64().expect(name);
    let mut bytes = vec![cooked.payload, cooked.table, cooked.dag];
    bytes.extend(actors.iter().map(actor_bytes));
    Made {
        bytes,
        built: count("hlodCellsBuilt"),
        kept: count("hlodCellsKept"),
    }
}

/// `kept` on a pool of one thread, the options as the fixture sets them.
fn cooked_in(instances: &[Instance], hlod: crate::Hlod, cache: &Path) -> Made {
    let tree = tree(4);
    kept(
        (instances, &tree),
        (hlod, Format::CURRENT),
        (cache, &|_| {}, 1),
    )
}

/// The world with the object `node` moved `by` metres along x, both its primitives.
fn moved(covers: &[SourceCover; 2], node: usize, by: f64) -> Vec<Instance<'_>> {
    let mut instances = world(covers, 2);
    for instance in instances.iter_mut().filter(|i| i.node == node) {
        instance.matrix[12] += by;
    }
    instances
}

/// The fixture's chain with HLOD 2's atlas named `side` texels a side.
fn chain_with_side(side: usize) -> crate::Hlod {
    let mut hlod = crate::tests::fixtures::hlod_chain();
    hlod.layers[2].texture_size = side;
    hlod
}

// Behaviour: a build keeps its six cells; built again unchanged, it builds none and writes the
// same bytes; an object of the first tile moved, it builds that tile's cell and the two above it,
// keeps the three others, and writes, to the byte, what a build of the moved world from an empty
// cache writes.
#[test]
fn a_moved_object_rebuilds_its_cell_and_the_cells_above_it_alone() {
    let covers = covers();
    let cache = crate::tests::directories::scratch("hlod-cells", "moved");
    let hlod = crate::tests::fixtures::hlod_chain();
    let first = cooked_in(&world(&covers, 2), hlod.clone(), &cache);
    assert_eq!((first.built, first.kept), (6, 0));
    let again = cooked_in(&world(&covers, 2), hlod.clone(), &cache);
    assert_eq!((again.built, again.kept), (0, 6));
    assert!(again.bytes == first.bytes, "a kept cell is the cell built");
    let incremental = cooked_in(&moved(&covers, 5, 3.0), hlod.clone(), &cache);
    assert_eq!((incremental.built, incremental.kept), (3, 3));
    let fresh = crate::tests::directories::scratch("hlod-cells", "moved-full");
    let full = cooked_in(&moved(&covers, 5, 3.0), hlod, &fresh);
    assert_eq!((full.built, full.kept), (6, 0));
    assert!(
        incremental.bytes == full.bytes,
        "incremental and full agree"
    );
    assert!(incremental.bytes != first.bytes, "the move is in the bytes");
    for dir in [cache, fresh] {
        fs::remove_dir_all(dir).ok();
    }
}

// Behaviour: HLOD 2's atlas side changed, its one cell is built again and no other — the cells
// below and the one above read their own layers' options —, and the bytes are a full build's.
#[test]
fn a_layer_option_rebuilds_that_layer_alone() {
    let covers = covers();
    let cache = crate::tests::directories::scratch("hlod-cells", "layer");
    let first = cooked_in(&world(&covers, 2), chain_with_side(256), &cache);
    assert_eq!((first.built, first.kept), (6, 0));
    let incremental = cooked_in(&world(&covers, 2), chain_with_side(128), &cache);
    assert_eq!((incremental.built, incremental.kept), (1, 5));
    let fresh = crate::tests::directories::scratch("hlod-cells", "layer-full");
    let full = cooked_in(&world(&covers, 2), chain_with_side(128), &fresh);
    assert!(
        incremental.bytes == full.bytes,
        "incremental and full agree"
    );
    for dir in [cache, fresh] {
        fs::remove_dir_all(dir).ok();
    }
}

// Behaviour: the RAM allowance and the threads change how fast and in how much memory the cells
// are built, never what they are: another allowance on another pool builds nothing.
#[test]
fn the_ram_allowance_and_the_threads_rebuild_nothing() {
    let covers = covers();
    let instances = world(&covers, 2);
    let tree = tree(4);
    let cache = crate::tests::directories::scratch("hlod-cells", "room");
    let hlod = crate::tests::fixtures::hlod_chain();
    let at = |ram: usize, threads: usize| {
        let edit = move |o: &mut Options| {
            o.ram_budget_mb = ram;
            o.threads = threads;
        };
        let format = (hlod.clone(), Format::CURRENT);
        kept((&instances, &tree), format, (&cache, &edit, threads))
    };
    let first = at(64, 1);
    assert_eq!((first.built, first.kept), (6, 0));
    let other = at(8192, 3);
    assert_eq!((other.built, other.kept), (0, 6));
    assert!(other.bytes == first.bytes);
    fs::remove_dir_all(cache).ok();
}

// Behaviour: a compiler whose cells are made in another format builds every cell again; a kept
// cell whose cooked images' level files left the texture store is built again too.
#[test]
fn another_format_or_a_lost_texture_level_rebuilds_the_cells() {
    let covers = covers();
    let instances = world(&covers, 2);
    let tree = tree(4);
    let cache = crate::tests::directories::scratch("hlod-cells", "format");
    let hlod = crate::tests::fixtures::hlod_chain();
    let at = |format: Format| {
        kept(
            (&instances, &tree),
            (hlod.clone(), format),
            (&cache, &|_| {}, 1),
        )
    };
    let first = at(Format::CURRENT);
    assert_eq!((first.built, first.kept), (6, 0));
    let next = Format {
        version: Format::CURRENT.version + 1,
        ..Format::CURRENT
    };
    let other = at(next);
    assert_eq!((other.built, other.kept), (6, 0));
    assert!(other.bytes == first.bytes);
    let native = crate::compiler::cache::storage::native_dir(&cache);
    fs::remove_dir_all(native.join(crate::texture::TEXTURE_DIR)).expect("the texture store");
    let lost = at(next);
    assert_eq!((lost.built, lost.kept), (6, 0));
    fs::remove_dir_all(cache).ok();
}
