//! What each HLOD cell of a compiled world stands for, in its table (`hlod/chain/objects.rs`):
//! each HLOD 0 cell its own objects, by their published node ranks, and the actors that poured
//! them; a cell above holds none of its own and stands for those of every cell under it.
use super::*;
use crate::hlod::chain::tests::decoded::table;
use crate::hlod::chain::WORLD_ROOTS_FILE;

/// The published rank of the node drawing a mesh under the actor named `actor`, in the node list
/// of the compiled scene (`list_nodes`).
fn object_of(listed: &Value, actor: &str) -> u64 {
    let nodes = listed["nodes"].as_array().expect("nodes");
    let root = nodes
        .iter()
        .find(|n| n["name"] == actor)
        .expect("the actor");
    (nodes.iter())
        .find(|n| n["mesh"] == json!(true) && n["parent"] == root["index"])
        .and_then(|n| n["index"].as_u64())
        .expect("its object")
}

// Behaviour: a world of two actors 300 m apart, each placing one triangle, under an instanced
// layer whose actors a merged layer builds, itself built by a merged top: each HLOD 0 cell lists
// its actor's object and names that actor; the level above lists none of its own, its cell the
// parent of both, standing for both; an actor kept out of the HLOD is in no cell, named nowhere.
#[test]
fn each_hlod_cell_names_the_objects_and_actors_it_stands_for() {
    let dir = scratch("world", "chain-objects");
    // The triangle with the bounds its positions declare, which place it in a cell.
    let bounded = json!({"accessors": [
        {"bufferView": 0, "componentType": 5126, "type": "VEC3", "count": 3,
         "min": [0.0, 0.0, 0.0], "max": [1.0, 1.0, 0.0]},
        {"bufferView": 1, "componentType": 5125, "type": "SCALAR", "count": 3},
    ]});
    let tri = json!([{"name": "Tri", "mesh": 0}]);
    model(&dir, "Models/Tri/tri.gltf", tri, bounded);
    let source = world(
        &dir,
        json!([
            {"id": "west", "source": "Models/Tri/tri.gltf"},
            {"id": "east", "source": "Models/Tri/tri.gltf", "translation": [300, 0, 0]},
            {"id": "out", "source": "Models/Tri/tri.gltf", "translation": [0, 0, 40],
             "settings": {"hlodInclude": false}},
        ]),
    );
    let cache = scratch("world", "chain-objects-cache");
    let mut options = crate::tests::fixtures::options(source, cache.clone());
    options.hlod = crate::Hlod::read(Some(&json!({"layers": [
        {"name": "near", "builder": "instanced", "parent": "mid"},
        {"name": "mid", "builder": "merge", "parent": "far"},
        {"name": "far", "builder": "merge"},
    ], "default": "near"})));
    let result = compile(&options, |_| {}).expect("the world compiles");
    let directory = options.key_directory(result["key"].as_str().expect("key"));
    let bytes = fs::read(directory.join(WORLD_ROOTS_FILE));
    let table = table(&bytes.unwrap_or_else(|e| panic!("{e}: {}", result["worldRoots"])));
    let listed = crate::list_nodes(&options, |_| {}).expect("the nodes list");
    assert_eq!(
        table["worldActors"],
        json!(["west", "east"]),
        "in scene order"
    );
    let hlod = table["hlod"].as_array().expect("cells");
    // Each HLOD 0 cell holding an object: its object and its actor, by rank.
    let held: Vec<(Value, Value, &Value)> = (hlod.iter())
        .filter(|cell| cell["objects"] != json!([]))
        .map(|cell| {
            assert_eq!(cell["level"], json!(0), "only an HLOD 0 cell holds its own");
            (
                cell["objects"].clone(),
                cell["worldActors"].clone(),
                &cell["parent"],
            )
        })
        .collect();
    let [west, east] = ["west", "east"].map(|actor| json!([object_of(&listed, actor)]));
    let expected = [(west, json!([0])), (east, json!([1]))];
    assert_eq!(
        held.iter()
            .map(|(o, a, _)| (o.clone(), a.clone()))
            .collect::<Vec<_>>(),
        expected
    );
    // Both lie in one cell of the level above, which holds none of its own: it stands for both.
    let parent = held[0].2.as_u64().expect("a parent") as usize;
    assert_eq!(held[1].2, &json!(parent));
    assert_eq!(hlod[parent]["level"], json!(1));
    assert_eq!(
        hlod[parent]["actorLevel"],
        json!(2),
        "far's actor stands for them"
    );
    clean([dir, cache]);
}
