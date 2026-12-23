//! What each HLOD cell's head holds, what the cook refuses to write in one, and how the index over
//! them is paged, on the stated world (`stated.rs`).
use super::decoded::decoded;
use super::decoded_index::{index_of, number};
use super::stated::{edited, parts, stated, Parts};
use super::*;
use crate::compiler::pages::bundles::lay_bundles;
use crate::compiler::tables::partition::EMPTY_FLAT;
use crate::hlod::chain::cell_entry::{Entry, Reach};
use trillion3d_page_codec::culling::CullingNode;

/// Each head decodes alone (`decoded`): the first cell's DAG in root and finer bundles, the rows
/// alone, the objects alone, and the world actors with the cells they poured.
#[test]
fn a_head_holds_what_its_cell_needs_and_names_nothing_outside() {
    let table = decoded(&stated());
    let hlod = table["hlod"].as_array().expect("cells");
    let counts = |cell: usize| {
        ["clusters", "groups", "rootBundles", "bundles"]
            .map(|key| hlod[cell][key].as_u64().unwrap_or(9))
    };
    let held: Vec<usize> = (hlod.iter())
        .map(|cell| cell["bundles"].as_array().expect("held").len())
        .collect();
    assert_eq!(held, [1, 2, 1, 0, 1, 1], "root bundles, and rows");
    // Cells 0 and 1 stand in cell 4; it and the rows of cell 2 in cell 5, cell 3 being empty.
    let children: Vec<_> = hlod.iter().map(|cell| cell["children"].clone()).collect();
    assert_eq!(json!(children), json!([0, 0, 0, 0, 2, 2]));
    assert_eq!(hlod[0]["clusters"], json!(56));
    assert_eq!(counts(0)[..3], [56, 12, 1]);
    assert_eq!(counts(3)[..3], [0, 0, 0], "objects alone");
    assert_eq!(hlod[3]["objects"], json!([4]));
    assert_eq!(hlod[1]["rows"]["count"], json!(2));
    assert_eq!(table["worldActors"], json!(["west", "l'été"]));
    assert_eq!(table["worldActorCells"], json!([[0, 1], [1, 2]]));
    assert_eq!(table["largest"], json!([56, hlod[0]["nodes"]]));
}

/// Behaviour: a world whose records would lie to a reader is refused, what is wrong named.
#[test]
fn a_world_that_would_not_read_back_is_refused() {
    type Edit = fn(&mut Parts);
    let cases: [(&str, Edit); 17] = [
        ("outside its cell", |p| p.world.groups[0].outputs.push(60)),
        ("a bundle names", |p| {
            // A cluster of the cell below among the top cell's children.
            let own = p.world.hlod(p.world.groups[12].children[0]);
            assert_eq!(own, 5);
            p.world.groups[12].children.push(0);
        }),
        ("in 0 leaves", |p| leaf_of(p).cluster_count -= 1),
        ("in 2 leaves", |p| {
            // The last leaf twice under the node whose children end the list.
            let nodes = &mut p.world.culling[0];
            let (count, last) = (nodes.len(), nodes.last().expect("a leaf").clone());
            let over = (nodes.iter_mut()).find(|n| n.first_child + n.child_count == count);
            over.expect("its parent").child_count += 1;
            nodes.push(last);
        }),
        ("outside its cell", |p| {
            p.world.culling[0][0].child_count = 99;
        }),
        ("outside its cell", |p| {
            p.world.culling[0][0].first_child = 0
        }),
        ("content's box", |p| {
            p.world.culling[0][0].max[0] -= 1.0;
        }),
        ("content's ball", |p| {
            p.world.culling[0][0].sphere[3] /= 2.0;
        }),
        ("content's errors", |p| {
            p.world.culling[0][0].max_parent_error = 0.0;
        }),
        ("nodes over", |p| {
            // Three nodes a cluster of the whole world: past any cell's bound.
            let more = p.world.culling[4][0].clone();
            let count = 3 * p.world.clusters.len();
            p.world.culling[4].extend(vec![more; count]);
        }),
        ("under a member's", |p| p.world.groups[0].error = -1.0),
        ("HLOD cell 0 before its parent", |p| {
            p.tree[0].parent = Some(0)
        }),
        ("shares its clusters' run", |p| p.world.actors.swap(0, 60)),
        ("node 31 has 0 parents", |p| {
            p.world.culling[0].push(CullingNode::default())
        }),
        ("group 13 of no cluster", |p| {
            let mut group = p.world.groups[0].clone();
            (group.children, group.outputs) = (Vec::new(), Vec::new());
            p.world.groups.push(group);
        }),
        ("the objects of another chain", |p| {
            p.objects.nodes.pop();
        }),
        ("of world actor 2", |p| p.objects.actors[0].push(2)),
    ];
    let wrong: Vec<String> = (cases.into_iter().enumerate())
        .filter_map(|(rank, (what, edit))| {
            let said = match edited(edit) {
                Ok(_) => "written".to_string(),
                Err(refused) => format!("{} {}", refused.code, refused.message),
            };
            let named = said.starts_with("INVALID_WORLD_ROOTS") && said.contains(what);
            (!named).then(|| format!("case {rank}, {what}: {said}"))
        })
        .collect();
    assert!(wrong.is_empty(), "{wrong:#?}");
}

/// A culling leaf of the cell of a DAG that holds several clusters, not the first.
fn leaf_of(parts: &mut Parts) -> &mut CullingNode {
    (parts.world.culling[0].iter_mut())
        .find(|n| n.child_count == 0 && n.first_cluster > 0 && n.cluster_count > 1)
        .expect("a leaf of several clusters")
}

/// Behaviour: a cell whose root pages do not come first, which its head could not hold in one run,
/// is refused.
#[test]
fn a_root_page_after_a_finer_one_is_refused() {
    let Parts {
        mut world, tree, ..
    } = parts().expect("the stated world");
    let assigned = world.assigned.take().expect("assigned");
    let pages: Vec<&[u8]> = (world.pages.iter()).map(|p| p.bytes.as_slice()).collect();
    let hlod = crate::tests::fixtures::hlod_chain();
    let mut laid = bundles::with_world_laying(&world, (&tree, &hlod), |laying| {
        lay_bundles((&world.clusters, &world.groups), &pages, (assigned, laying))
    })
    .expect("laid");
    let own = cell_records::cut(&world, &laid, tree.len()).expect("root pages first");
    let last = own[0].bundles.end - 1;
    assert!(last > own[0].roots, "two finer pages");
    laid.root[last] = true;
    let refused = cell_records::cut(&world, &laid, tree.len()).expect_err("refused");
    assert!(refused.message.contains("a root bundle after a finer one"));
}

/// An entry of a cell whose head is a header alone, at `offset`.
fn entry(cell: usize, offset: usize) -> Entry {
    Entry {
        cell,
        counts: [0; 6],
        offset,
        records: 64,
        head: 64,
        bytes: 64,
        sha256: [0; 32],
        children: 0,
    }
}

/// Behaviour: heads that overlap, a head that states other counts than its entry, an actor with
/// neither root bundle nor row, and an index box or range short of a cell's are refused.
#[test]
fn a_head_or_a_page_that_is_not_what_is_said_of_it_is_refused() {
    let mut bin = vec![0u8; 128];
    bin[64 + 8] = 1;
    let entries = [entry(0, 0), entry(1, 64)];
    refusals::check_heads(&entries, &bin).expect("two heads end to end");
    type Edit = fn(&mut [Entry; 2], &mut Vec<u8>);
    let cases: [(&str, Edit); 7] = [
        ("overlaps another", |e, _| e[1].offset = 60),
        ("overlaps another", |e, _| e[0].records = 65),
        ("overlaps another", |e, _| e[0].head = 65),
        ("past the binary", |_, bin| bin.truncate(127)),
        ("other counts", |e, _| e[0].counts[2] = 3),
        ("other counts", |_, bin| bin[8] = 7),
        ("no root bundle", |e, bin| {
            (e[0].counts[0], bin[12]) = (1, 1);
            (e[0].counts[2], bin[20]) = (1, 1);
        }),
    ];
    for (what, edit) in cases {
        let (mut entries, mut bin) = (entries.clone(), bin.clone());
        edit(&mut entries, &mut bin);
        let refused = refusals::check_heads(&entries, &bin).expect_err(what);
        assert!(refused.message.contains(what), "{}", refused.message);
    }
    let reach = |range, side| Reach {
        range,
        bounds: [0.0, 0.0, 0.0, side, side, side],
    };
    let slot = reach(8.0, 4.0);
    refusals::check_reach(&slot, &slot).expect("itself");
    for past in [reach(9.0, 4.0), reach(8.0, 5.0)] {
        assert!(refusals::check_reach(&slot, &past).is_err());
    }
}

/// A chain of 5 461 cells: 64 × 64 of 8 m, then six levels of cells twice as wide.
fn wide_chain() -> Vec<HlodNode> {
    let (mut tree, mut first) = (Vec::new(), 0);
    for level in 0..7usize {
        let side = 64 >> level;
        for at in 0..side * side {
            let (x, z, wide) = (at % side, at / side, 8.0 * (1 << level) as f64);
            let from = [x as f64 * wide, z as f64 * wide];
            let square = [from[0], 0.0, from[1], from[0] + wide, 1.0, from[1] + wide];
            tree.push(HlodNode {
                parent: (side > 1).then(|| first + side * side + z / 2 * (side / 2) + x / 2),
                level,
                grid: level,
                rung: 0,
                actor: None,
                actor_level: level,
                warmup: false,
                shown: square,
                seen_from: 2.0 * wide,
                content: square,
                cell: UNBOUNDED,
            });
        }
        first += side * side;
    }
    tree
}

/// Behaviour: a wide chain is indexed in pages of one stream unit, at most eight a page, each cell
/// once, under a table of constant size. A page reaches wherever an actor it lists may be drawn: in
/// its place, as far as its parent is asked for, and everywhere for the actor of no parent. A page of
/// near cells is asked for no farther, whatever the coarser cells over the same ground.
#[test]
fn a_wide_chain_is_paged_by_reach_then_by_place() {
    let tree = wide_chain();
    refusals::check_chain(&tree).expect("each cell before its parent");
    let mut entries: Vec<_> = (0..tree.len())
        .map(|cell| Entry {
            counts: [1, 1, 1, 0, 1, 0],
            ..entry(cell, 64 * cell)
        })
        .collect();
    cell_entry::count_children(&mut entries, &tree);
    let mut bin = vec![0; 64 * tree.len()];
    let objects = ChainObjects::default();
    let (table, _) =
        cell_index::with_index(&mut bin, (&tree, &entries), &objects).expect("indexed");
    assert_eq!(table.len(), 1016);
    let (_, _, index) = index_of(&table, &bin);
    assert_eq!(index.entries.len(), tree.len(), "each cell once");
    let (mut mixed, mut pages) = (0, 0);
    for page in (index.slots.iter()).filter(|s| s["kind"] == json!(2)) {
        assert!(page["bytes"].as_u64() <= Some(STREAM_BUNDLE_BYTES as u64));
        let range = page["range"].as_f64().unwrap_or(f64::INFINITY);
        let bounds: Vec<f64> = serde_json::from_value(page["bounds"].clone()).expect("a box");
        let (mut near, mut far) = (f64::INFINITY, 0.0f64);
        for cell in page["listed"].as_array().expect("cells") {
            let rank = number(cell);
            let children = tree.iter().filter(|node| node.parent == Some(rank)).count();
            assert_eq!(index.entries[&rank]["children"], json!(children));
            let over = tree[rank].parent;
            let reach = over.map_or(f64::INFINITY, |over| tree[over].seen_from);
            (near, far) = (near.min(reach), far.max(reach));
            let parent = over.map_or(EMPTY_FLAT, |over| tree[over].shown);
            let holds = |k| bounds[k] <= parent[k] && bounds[3 + k] >= parent[3 + k];
            assert!((0..3).all(holds), "the page holds its cells' parents");
        }
        assert_eq!(range, far, "as far as its farthest actor is drawn");
        (mixed, pages) = (mixed + usize::from(near < far), pages + 1);
    }
    assert!(
        mixed <= 1,
        "near cells lie apart from far ones, but in one page"
    );
    assert!(pages > 8, "index pages over the cells' pages");
}

/// Behaviour: where the finest grid reaches past the coarser ones over it, the page of a cell is still
/// asked for wherever the pages of the cells under it are: its range is no shorter, its box holds
/// theirs.
#[test]
fn a_page_reaches_wherever_the_pages_under_its_cells_do() {
    let mut tree = wide_chain();
    for node in tree.iter_mut().filter(|node| node.level == 0) {
        node.seen_from = 5000.0;
    }
    let mut entries: Vec<_> = (0..tree.len())
        .map(|cell| Entry {
            counts: [0, 0, 0, 0, 0, 0],
            ..entry(cell, 64 * cell)
        })
        .collect();
    cell_entry::count_children(&mut entries, &tree);
    let mut bin = vec![0; 64 * tree.len()];
    let (table, _) = cell_index::with_index(&mut bin, (&tree, &entries), &ChainObjects::default())
        .expect("indexed");
    let (_, _, index) = index_of(&table, &bin);
    let mut page_of = vec![(0.0, vec![]); tree.len()];
    for page in (index.slots.iter()).filter(|s| s["kind"] == json!(2)) {
        let bounds: Vec<f64> = serde_json::from_value(page["bounds"].clone()).expect("a box");
        for cell in page["listed"].as_array().expect("cells") {
            page_of[number(cell)] = (page["range"].as_f64().expect("a range"), bounds.clone());
        }
    }
    for (cell, node) in tree.iter().enumerate() {
        let Some(parent) = node.parent else { continue };
        let (range, outer) = &page_of[parent];
        assert!(
            range >= &node.seen_from,
            "cell {cell}'s range, {parent}'s page"
        );
        let holds = |k| outer[k] <= node.shown[k] && outer[3 + k] >= node.shown[3 + k];
        assert!((0..3).all(holds), "cell {cell}'s bounds, {parent}'s page");
    }
}
