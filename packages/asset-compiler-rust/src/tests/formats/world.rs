//! What the world driver yields from actors placing models, and what it leaves out, telling it.
use super::*;
use crate::tests::fixture_shapes::{triangle_bin, triangle_gltf};
use crate::tests::formats::{converted_by, unity::project::node_named};
use plugins::scene::archive::tests::{zip_bytes, Entry};

mod archived;
mod budget;
mod chain_objects;
mod graphs;
mod marks;
mod motion;
mod placed;
mod tables;
mod told;

/// The world `source` converted, its intermediate scene's document.
fn prepare(source: &Path, cache: &Path) -> std::result::Result<Value, (&'static str, String)> {
    let directory = converted_by("world", source, cache)?;
    Ok(crate::tests::fixtures::read_json(
        &directory.join("model.gltf"),
    ))
}

/// The world of `actors` written in `dir` and converted in `cache`: its document, and the report its
/// manifest holds (`unsupported` counts, `notes`).
fn told(dir: &Path, cache: &Path, actors: Value) -> (Value, Value) {
    let source = world(dir, actors.clone());
    let directory =
        converted_by("world", &source, cache).unwrap_or_else(|e| panic!("{actors}: {e:?}"));
    let read = |file: &str| crate::tests::fixtures::read_json(&directory.join(file));
    (read("model.gltf"), read("manifest.json"))
}

/// Whether `manifest` counts `code` and tells it in a note holding each of `words`.
fn tells(manifest: &Value, code: &str, words: &[&str]) -> bool {
    let notes = manifest["notes"].as_array().into_iter().flatten();
    manifest["unsupported"][code]
        .as_u64()
        .is_some_and(|count| count > 0)
        && notes
            .filter_map(Value::as_str)
            .any(|note| words.iter().all(|word| note.contains(word)))
}

/// Writes a glTF of one triangle mesh under `dir/relative`, its nodes `nodes`, with `more` fields.
fn model(dir: &Path, relative: &str, nodes: Value, more: Value) {
    let path = dir.join(relative);
    fs::create_dir_all(path.parent().expect("parent")).expect("directory");
    let bin = path.with_extension("bin");
    fs::write(&bin, triangle_bin()).expect("binary");
    let uri = bin.file_name().expect("name").to_string_lossy().to_string();
    let mut gltf = triangle_gltf(json!({"uri": uri, "byteLength": 48}), nodes);
    for (key, value) in more.as_object().into_iter().flatten() {
        gltf[key] = value.clone();
    }
    fs::write(path, serde_json::to_vec(&gltf).expect("json")).expect("model");
}

/// Writes the world of `actors` at `dir/world.t3dworld`.
fn world(dir: &Path, actors: Value) -> PathBuf {
    world_at(&dir.join("world.t3dworld"), actors)
}

/// Writes the world of `actors` at `path`.
fn world_at(path: &Path, actors: Value) -> PathBuf {
    let world = json!({"format": "trillion3d-world-1", "actors": actors});
    fs::write(path, serde_json::to_vec(&world).expect("json")).expect("world");
    path.to_path_buf()
}

/// The world's two shared models: a chair, a group holding a mesh, and a table, one mesh, both
/// named `Chair` inside.
fn models(dir: &Path) {
    let chair =
        json!([{"name":"Chair","children":[1],"translation":[0,1,0]},{"name":"Seat","mesh":0}]);
    model(dir, "Models/Chair/chair.gltf", chair, json!({}));
    model(
        dir,
        "Models/Table/table.gltf",
        json!([{"name":"Chair","mesh":0}]),
        json!({}),
    );
}

fn clean(dirs: [PathBuf; 2]) {
    dirs.iter()
        .for_each(|dir| fs::remove_dir_all(dir).expect("cleanup"));
}

fn named<'g>(gltf: &'g Value, name: &str) -> &'g Value {
    node_named(gltf, name).unwrap_or_else(|| panic!("no node {name}"))
}

fn of_actor<'g>(gltf: &'g Value, actor: &str) -> Vec<&'g Value> {
    let nodes = gltf["nodes"].as_array().expect("nodes");
    nodes
        .iter()
        .filter(|n| n["extras"]["actor"] == actor)
        .collect()
}

// Behaviour: actors placing models of two formats become one scene: each actor a node named by
// its id, holding its transform and its model's whole hierarchy; a model placed twice is read
// once, its meshes shared; every node an actor pours carries its id and settings, so two models
// that each hold a `Chair` stay apart by actor.
#[test]
fn actors_of_several_formats_pour_their_hierarchy_under_their_id() {
    let dir = scratch("world", "pour");
    models(&dir);
    let obj = golden_dir("obj/tiny");
    fs::create_dir_all(dir.join("Models/Tiny")).expect("directory");
    for file in ["scene.obj", "scene.mtl", "textures/diffuse.png"] {
        let to = dir.join("Models/Tiny").join(file);
        fs::create_dir_all(to.parent().expect("parent")).expect("directory");
        fs::copy(obj.join(file), to).expect("copy");
    }
    let source = world(
        &dir,
        json!([
            {"id":"chair-1","source":"Models/Chair/chair.gltf","translation":[5,0,0],
             "settings":{"hlod":"Far","spatiallyLoaded":true}},
            {"id":"chair-2","source":"Models/Chair/chair.gltf","matrix":[1,0,0,0,0,1,0,0,0,0,1,0,0,0,9,1]},
            {"id":"table","source":"Models/Table/table.gltf","settings":{"hlodInclude":false}},
            {"id":"tiny","source":"Models/Tiny/scene.obj"},
        ]),
    );
    let cache = scratch("world", "pour-cache");
    let gltf = prepare(&source, &cache).expect("the world converts");
    let one = named(&gltf, "chair-1");
    assert_eq!(
        one["translation"],
        json!([5, 0, 0]),
        "as the world writes it"
    );
    // Every node the actor pours carries its layer, its group too: no mark, never told unplaced.
    assert_eq!(
        one["extras"],
        json!({"spatiallyLoaded":true,"actor":"chair-1","actorLayer":"Far"})
    );
    assert_eq!(named(&gltf, "chair-2")["matrix"][14], json!(9));
    let nodes = gltf["nodes"].as_array().expect("nodes");
    // chair-1's group keeps its child and its own transform.
    let group = one["children"][0].as_u64().expect("a child") as usize;
    assert_eq!(nodes[group]["name"], "Chair");
    assert_eq!(nodes[group]["translation"], json!([0, 1, 0]));
    let seat = &nodes[nodes[group]["children"][0].as_u64().expect("seat") as usize];
    assert_eq!(seat["name"], "Seat");
    assert_eq!(seat["extras"]["actorLayer"], "Far");
    // The chair placed twice is read once: both seats draw one mesh.
    let seats: Vec<_> = nodes.iter().filter(|n| n["name"] == "Seat").collect();
    assert_eq!(seats.len(), 2);
    assert_eq!(seats[0]["mesh"], seats[1]["mesh"]);
    // The table's `Chair` is the table's, apart from the chair's.
    let tables = of_actor(&gltf, "table");
    let table_chair = tables
        .iter()
        .find(|n| n["name"] == "Chair")
        .expect("the table's Chair");
    assert_eq!(table_chair["extras"]["hlodInclude"], json!(false));
    assert!(table_chair["mesh"].is_u64());
    assert_eq!(
        of_actor(&gltf, "chair-1").len(),
        3,
        "the actor's node, the group, the seat"
    );
    // The OBJ, read by its own driver, draws under its actor.
    assert!(of_actor(&gltf, "tiny").iter().any(|n| n["mesh"].is_u64()));
    let uris = gltf["images"]
        .as_array()
        .expect("images")
        .iter()
        .filter_map(|i| i["uri"].as_str());
    assert!(
        uris.clone()
            .any(|uri| uri == "Models/Tiny/textures/diffuse.png"),
        "{:?}",
        uris.collect::<Vec<_>>()
    );
    // Only the actors stand at the root.
    let roots = gltf["scenes"][0]["nodes"].as_array().expect("roots");
    let names: Vec<_> = roots
        .iter()
        .map(|r| nodes[r.as_u64().expect("rank") as usize]["name"].clone())
        .collect();
    assert_eq!(names, ["chair-1", "chair-2", "table", "tiny"]);
    clean([dir, cache]);
}

// Behaviour: a directory whose top holds a world is the world's, the models under it its inputs,
// even a model beside it.
#[test]
fn a_directory_holding_a_world_is_the_worlds() {
    let dir = scratch("world", "directory");
    models(&dir);
    model(&dir, "beside.gltf", json!([{"mesh":0}]), json!({}));
    world(&dir, json!([{"id":"a","source":"beside.gltf"}]));
    let cache = scratch("world", "directory-cache");
    let gltf = prepare(&dir, &cache).expect("the directory converts as a world");
    assert_eq!(of_actor(&gltf, "a").len(), 2);
    clean([dir, cache]);
}
