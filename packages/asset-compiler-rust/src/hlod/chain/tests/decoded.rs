//! The tests' reading of the bytes the cook wrote (`../cell_records.rs`, `../cell_index.rs`): the
//! table, the index it opens on and every cell's head, read as a reader does — each range checked by
//! its digest, each head decoded alone — into one document whose keys name each field, every rank
//! made the world's again, so a test reads what a load reads.
use crate::hlod::chain::cell_records::{CELL_MAGIC, CELL_STRIDES};
use crate::hlod::chain::tests::decoded_index::{filled, index_of, number, opened, ranged};
use crate::hlod::chain::*;
use trillion3d_page_codec::culling::CULLING_STRIDE;

/// `list` of a cell's own ranks, each below `count`, counted in the world from `base`.
fn moved(list: Value, (base, count): (usize, usize)) -> Value {
    let ranks = list.as_array().expect("a list").iter();
    let inside = |rank: usize| {
        assert!(rank < count, "rank {rank} of {count}, outside its cell");
        rank + base
    };
    json!(ranks.map(|rank| inside(number(rank))).collect::<Vec<_>>())
}

/// The records of the head `entry` names in `bin`, read alone, added to the document `out`: its
/// ranks made the world's.
fn add_head(entry: &Value, bin: &[u8], out: &mut Value) {
    let at = |key: &str| number(&entry[key]);
    let head = ranged(
        bin,
        (at("offset"), at("headBytes")),
        entry["sha256"].as_str().expect("a digest"),
    );
    let mut r = opened(&head[..at("recordBytes")], CELL_MAGIC);
    assert_eq!(r.word() as usize, at("cell"));
    let counts = [(); 6].map(|_| r.word() as usize);
    let stated = [
        "bundles",
        "rootBundles",
        "clusters",
        "groups",
        "nodes",
        "rows",
    ]
    .map(at);
    assert_eq!(counts, stated, "the counts of its entry");
    let [bundles, roots, clusters, groups, nodes, rows] = counts;
    let [objects, pool, first] = [(); 3].map(|_| r.word() as usize);
    let listed = |key: &str| out[key].as_array().expect("a list").len();
    let (bundle_base, cluster_base) = (listed("bundles"), listed("clusters"));
    assert_eq!(first, bundle_base, "the bundles counted cell after cell");
    r.pool = CELL_STRIDES[0]
        + (CELL_STRIDES[1..]
            .iter()
            .zip([bundles, clusters, groups, nodes]))
        .map(|(stride, count)| stride * count)
        .sum::<usize>();
    filled(r.bytes, r.pool, pool);
    r.at = CELL_STRIDES[0];
    for _ in 0..bundles {
        let bundle = json!({"offset":r.wide() + at("offset"),"bytes":r.word(),"count":r.word(),
            "dependencies":moved(r.pooled(), (bundle_base, bundles)),"sha256":r.digest()});
        let place = (number(&bundle["offset"]), number(&bundle["bytes"]));
        ranged(bin, place, bundle["sha256"].as_str().expect("a digest"));
        push(out, "bundles", bundle);
    }
    for slot in cluster_base..cluster_base + clusters {
        let mut cluster = r.cluster(slot, at("cell"));
        assert!(number(&cluster["bundle"]) < bundles, "a bundle of its cell");
        cluster["bundle"] = json!(number(&cluster["bundle"]) + bundle_base);
        push(
            out,
            "pages",
            json!({"bundle":cluster["bundle"],"offset":cluster["offset"],"level":cluster["level"],
                "bytes":cluster["page"]["pageBytes"],"lodError":cluster["lodError"]}),
        );
        push(out, "clusters", cluster);
    }
    for _ in 0..groups {
        let mut group = json!({"level":r.word(),"children":moved(r.pooled(), (cluster_base, clusters)),
            "outputs":moved(r.pooled(), (cluster_base, clusters))});
        r.word();
        group["error"] = r.float();
        group["sphere"] = r.floats(4);
        push(out, "groups", group);
    }
    let culling: Vec<Vec<f64>> = (0..nodes)
        .map(|_| (0..CULLING_STRIDE).map(|_| r.f64()).collect())
        .collect();
    push(
        out,
        "culling",
        json!({"cluster":cluster_base,"nodes":culling}),
    );
    for node in &culling {
        let (inner, first) = (node[13] > 0.0, if node[13] > 0.0 { 12 } else { 14 });
        let end = (node[first] + node[first + 1]) as usize;
        assert!(
            end <= if inner { nodes } else { clusters },
            "a node of its cell"
        );
    }
    r.at = r.pool + 4 * (pool - objects);
    let mut ranks = |count: usize| json!((0..count).map(|_| r.word()).collect::<Vec<_>>());
    let mut cell = entry.clone();
    cell["objects"] = ranks(objects);
    // The rows' bundle is its last, held with its root pages.
    let own = (rows > 0).then(|| bundle_base + bundles - 1);
    let held = (bundle_base..bundle_base + roots).chain(own);
    cell["bundles"] = json!(held.collect::<Vec<_>>());
    cell["rows"] = json!({"bundle":own,"count":rows});
    push(out, "hlod", cell);
}

/// `value` after the list `key` of `out`.
fn push(out: &mut Value, key: &str, value: Value) {
    out[key].as_array_mut().expect("a list").push(value);
}

/// The world of the table `table` over the binary `bin`: its `bundles`, `pages`, `clusters` and
/// `groups` by the world's ranks, its `hlod` cells, each one's `culling` nodes with the rank of its
/// first cluster, and its `worldActors`.
pub(crate) fn world_of(table: &[u8], bin: &[u8]) -> Value {
    let (told, mut out, index) = index_of(table, bin);
    for key in ["bundles", "pages", "clusters", "groups", "culling", "hlod"] {
        out[key] = json!([]);
    }
    for entry in index.entries.values() {
        add_head(entry, bin, &mut out);
    }
    let clusters = out["clusters"].as_array().map(Vec::len);
    assert_eq!(json!(clusters), told["clusters"]);
    for key in ["version", "payload", "largest"] {
        out[key] = told[key].clone();
    }
    // The world actors that poured each cell's objects, as their section files them.
    let cells = out["worldActorCells"].as_array().expect("cells").clone();
    for (rank, cell) in out["hlod"]
        .as_array_mut()
        .expect("cells")
        .iter_mut()
        .enumerate()
    {
        let poured = |own: &Value| own.as_array().is_some_and(|own| own.contains(&json!(rank)));
        let actors = (cells.iter().enumerate()).filter(|(_, own)| poured(own));
        cell["worldActors"] = json!(actors.map(|(actor, _)| actor).collect::<Vec<_>>());
    }
    out
}

/// The world a compile wrote in `directory` (`world_of`).
pub(crate) fn world_in(directory: &Path) -> Value {
    let read = |file: &str| fs::read(directory.join(file)).expect(file);
    world_of(&read(WORLD_ROOTS_FILE), &read(WORLD_ROOTS_BIN))
}

/// What a load reads of `cooked` (`world_of`).
pub(crate) fn decoded(cooked: &Cooked) -> Value {
    world_of(&cooked.table, &cooked.payload)
}

/// The cluster of `table` (`decoded`) whose page lies at `offset` of bundle `bundle`.
fn world_cluster(table: &Value, bundle: u64, offset: u64) -> &Value {
    (table["clusters"].as_array().expect("clusters").iter())
        .find(|c| c["bundle"] == json!(bundle) && c["offset"] == json!(offset))
        .expect("a cluster at that place")
}

/// The bytes of the page of `cluster` in `payload`, its bundle's start and its own offset there.
fn world_bytes<'a>(table: &Value, payload: &'a [u8], cluster: &Value) -> &'a [u8] {
    let at = |value: &Value| value.as_u64().expect("a number") as usize;
    let start = at(&table["bundles"][at(&cluster["bundle"])]["offset"]) + at(&cluster["offset"]);
    &payload[start..start + at(&cluster["page"]["pageBytes"])]
}

/// The pages of a cooked world (`table` as `decoded` gives it, the pages in `payload`). A page is
/// expanded to its resident page ONCE, whoever names it: the vertices a page names are found in the
/// resident pages of the clusters it names them in, each expanded from its own references the same
/// way, never decoded again for each reference.
pub(crate) struct WorldPages<'a> {
    table: &'a Value,
    payload: &'a [u8],
    /// The cluster at each place: its bundle and its offset in the pool there, in bytes.
    places: std::collections::HashMap<(usize, usize), &'a Value>,
    /// The resident page of each cluster place, once expanded.
    residents: std::collections::HashMap<(usize, usize), Vec<u8>>,
}

impl<'a> WorldPages<'a> {
    pub(crate) fn new(table: &'a Value, payload: &'a [u8]) -> Self {
        let places = (table["clusters"].as_array().expect("clusters").iter())
            .map(|c| {
                (
                    (number(&c["bundle"]), number(&c["page"]["residentOffset"])),
                    c,
                )
            })
            .collect();
        Self {
            table,
            payload,
            places,
            residents: Default::default(),
        }
    }

    /// The page at `offset` of bundle `bundle` decoded whole: the vertices it names found in the
    /// pages it names them in.
    pub(crate) fn page(
        &mut self,
        (bundle, offset): (u64, u64),
    ) -> trillion3d_page_codec::DecodedPage {
        let (table, payload) = (self.table, self.payload);
        let cluster = world_cluster(table, bundle, offset);
        let named = self.named(cluster);
        let named: Vec<&[u8]> = named.iter().map(Vec::as_slice).collect();
        let bytes = world_bytes(table, payload, cluster);
        trillion3d_page_codec::decode_with(bytes, 1 << 24, &named).expect("a WGP3 page")
    }

    /// The resident page of each cluster the page of `cluster` names a vertex of, in the order of
    /// its pairs (`tests::base::PrimitivePages`: the rank in the bundle's dependencies, above the
    /// words to the cluster in its bundle's place in the pool).
    fn named(&mut self, cluster: &Value) -> Vec<Vec<u8>> {
        let (table, payload) = (self.table, self.payload);
        let bytes = world_bytes(table, payload, cluster);
        let raw = trillion3d_page_codec::disk::read_raw(bytes, usize::MAX).expect("a WGP3 page");
        let own = number(&cluster["bundle"]);
        let dependencies = table["bundles"][own]["dependencies"]
            .as_array()
            .expect("dependencies");
        crate::tests::base::named_pages(
            &raw.refs.pairs,
            own,
            |rank| number(&dependencies[rank - 1]),
            |bundle, place| {
                let target = (self.places.get(&(bundle, place * 4)).copied())
                    .expect("the cluster a pair names");
                self.resident(target)
            },
        )
    }

    /// The resident page of `cluster`, expanded the first time it is asked for.
    fn resident(&mut self, cluster: &Value) -> Vec<u8> {
        let key = (
            number(&cluster["bundle"]),
            number(&cluster["page"]["residentOffset"]),
        );
        if let Some(done) = self.residents.get(&key) {
            return done.clone();
        }
        let (table, payload) = (self.table, self.payload);
        let named = self.named(cluster);
        let named: Vec<&[u8]> = named.iter().map(Vec::as_slice).collect();
        let bytes = world_bytes(table, payload, cluster);
        let resident = trillion3d_page_codec::resident::expand(bytes, usize::MAX, &named)
            .expect("a resident page");
        self.residents.insert(key, resident.clone());
        resident
    }
}
