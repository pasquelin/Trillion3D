//! The classes a merged layer collapses its equivalent materials by (`builds::actors`'s
//! `merged_actors`): a layer baking its materials reads those a graph splits (`Builder::classes`),
//! one keeping them those no graph splits (`Builder::kept_classes`), as it reads no graph.
use super::*;
use crate::hlod::chain::builds::Wears;

/// A chain of three merged levels over HLOD 0, each keeping its materials.
fn kept_chain() -> crate::Hlod {
    let merged = |level: usize| {
        let mut layer = json!({"name": format!("hlod{level}"), "builder": "merge"});
        match level {
            3 => layer["spatiallyLoaded"] = json!(false),
            _ => layer["parent"] = json!(format!("hlod{}", level + 1)),
        }
        layer
    };
    let chain = json!({
        "layers": [{"name": "hlod0", "builder": "instanced", "parent": "hlod1"},
            merged(1), merged(2), merged(3)],
        "default": "hlod0"
    });
    crate::Hlod::read(Some(&chain)).expect("the chain reads")
}

/// The materials the merged actors of one tile under `kept_chain` wear, its two materials in the
/// classes `classes` for a layer baking its materials and `kept` for one keeping them.
fn worn(classes: &Classes, kept: &Classes) -> BTreeSet<Option<u64>> {
    let covers = merged_covers();
    let instances = world(&covers, 1);
    let chain = tree(1);
    let hlod = kept_chain();
    let cache = crate::tests::directories::scratch("hlod-kept", "classes");
    let o = crate::tests::fixtures::options(cache.clone(), cache.clone());
    let materials: BTreeSet<Option<u64>> = instances.iter().map(|i| i.material).collect();
    let source = (&json!({}), &[][..], Path::new("."));
    let library = Library::new(source, &materials, (&o, 0)).expect("the library");
    let mut building = builder((&library, classes), (&o, &hlod), None);
    building.kept_classes = kept;
    let (_, actors) = cooked_by(&instances, &chain, &building).expect("the world cooks");
    fs::remove_dir_all(cache).ok();
    (actors.iter())
        .filter_map(|actor| match actor.wears {
            Wears::Merged(material) => Some(material),
            Wears::Flattened { .. } => None,
        })
        .collect()
}

// Behaviour: the tile's two materials in two classes for a layer baking its materials — a graph
// draws the second — and in one for a layer keeping them: the merged layers keeping them collapse
// both into the first; their classes the other way round, they keep both apart.
#[test]
fn a_layer_keeping_its_materials_collapses_them_by_the_classes_no_graph_splits() {
    let split: Classes = [(Some(0), Some(0)), (Some(1), Some(1))].into();
    let collapsed: Classes = [(Some(0), Some(0)), (Some(1), Some(0))].into();
    assert_eq!(worn(&split, &collapsed), BTreeSet::from([Some(0)]));
    assert_eq!(worn(&collapsed, &split), BTreeSet::from([Some(0), Some(1)]));
}
