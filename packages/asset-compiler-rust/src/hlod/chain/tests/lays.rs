//! The coordinates the merged cells of every level lay a source mesh at, made once in a compile
//! (`merge::Lays`): one tile of objects whose texture set repeats across them — each part bakes on
//! its own mesh —, under three merged levels over the same objects.
use super::*;
use crate::hlod::chain::builds::actor_bytes;
use crate::hlod::flatten::merge::Lays;
use trillion3d_page_codec::encode::Attribute;
use trillion3d_page_codec::FLAG_UV;

/// A plate of `n` × `n` quads `size` metres across whose texture set repeats every 4 metres, its
/// cover with the LODs a merged layer takes (`merged_cover`).
fn tiled_cover(n: usize, size: f32, upright: bool) -> SourceCover {
    let (positions, indices) = plate(n, size, upright);
    let tiled =
        (positions.as_chunks::<3>().0.iter()).flat_map(|p| [p[0] / 4.0, p[2] / 4.0 + p[1] / 4.0]);
    let set = Attribute {
        flag: FLAG_UV,
        width: 2,
        values: tiled.collect(),
    };
    merged_cover_carrying((positions, indices), &[&set])
}

/// The world's bundles, table and DAG records and its actors' bytes, built on one thread — each
/// cell after the other —, its lays kept as the job's allowance allows or never (`shared`); and
/// the lays its cells asked and made.
fn laid(shared: bool) -> (Vec<Vec<u8>>, (usize, usize)) {
    let covers = [tiled_cover(16, 12.0, false), tiled_cover(8, 4.0, true)];
    let instances = world(&covers, 1);
    let chain = tree(1);
    let hlod = super::lowered::merged_chain([64, 64, 64]);
    let cache =
        crate::tests::directories::scratch("hlod-lays", if shared { "shared" } else { "alone" });
    let mut o = crate::tests::fixtures::options(cache.clone(), cache.clone());
    o.hlod = Ok(hlod.clone());
    let materials: BTreeSet<Option<u64>> = instances.iter().map(|i| i.material).collect();
    let source = (&json!({}), &[][..], Path::new("."));
    let pool = rayon::ThreadPoolBuilder::new()
        .num_threads(1)
        .build()
        .expect("a pool");
    let made = pool.install(|| {
        let mut library = crate::hlod::flatten::Library::new(source, &materials, (&o, 0))?;
        if !shared {
            library.lays = Lays::new(0);
        }
        let classes = crate::hlod::flatten::merge::classes(source.0, &materials, (&[], &[]));
        let building = builder((&library, &classes), (&o, &hlod), None);
        let (cooked, actors) = cooked_by(&instances, &chain, &building)?;
        let mut bytes = vec![cooked.payload, cooked.table, cooked.dag];
        bytes.extend(actors.iter().map(actor_bytes));
        Ok::<_, crate::CompilerError>((bytes, library.lays.counts()))
    });
    fs::remove_dir_all(cache).ok();
    made.expect("the world cooks")
}

// Behaviour: each of the three cells lays the tile's two source meshes, each at its first object's
// unwrap — the same part at every level —: six lays asked, two made, the cells above reading the
// first cell's; and the world's every byte is what it is when every cell makes its own.
#[test]
fn the_cells_above_read_the_lays_the_cell_below_made() {
    let (shared, (asked, made)) = laid(true);
    let (alone, counts) = laid(false);
    assert_eq!(counts, (6, 6), "kept nowhere, every lay is made");
    assert_eq!((asked, made), (6, 2));
    assert!(shared == alone, "a lay read is the lay made");
}
