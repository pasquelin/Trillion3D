//! What the world driver yields from actors placing models, and what it refuses, naming the actor.
use super::*;
use crate::tests::fixture_shapes::{triangle_bin, triangle_gltf};
use plugins::scene::{route, PreparedScene, Routed, SceneRequest};

/// Passes the source through the router then the driver it picks, as the compiler does, and
/// yields the intermediate scene's document.
fn prepare(source: &Path, cache: &Path) -> std::result::Result<Value, (&'static str, String)> {
    let prepared = match route(source).map_err(|error| (error.code, error.message))? {
        Routed::Driver(plugin, inputs) => {
            assert_eq!(plugin.name(), "world", "{}", source.display());
            plugin.prepare(&SceneRequest {
                source,
                inputs: &inputs,
                cache,
                cancelled: &AtomicBool::new(false),
                progress: &|_| {},
                ram_budget: crate::tests::RAM_BUDGET,
            })
        }
        Routed::Manifest => panic!("routed to the manifest"),
    };
    match prepared.map_err(|error| (error.code, error.message))? {
        PreparedScene::Converted { directory, .. } => {
            let text = fs::read(directory.join("model.gltf")).expect("the scene is written");
            Ok(serde_json::from_slice(&text).expect("the scene reads"))
        }
        _ => panic!("the world driver always converts"),
    }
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
    let path = dir.join("world.t3dworld");
    let world = json!({"format": "trillion3d-world-1", "actors": actors});
    fs::write(&path, serde_json::to_vec(&world).expect("json")).expect("world");
    path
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
    let nodes = gltf["nodes"].as_array().expect("nodes");
    nodes
        .iter()
        .find(|n| n["name"] == name)
        .unwrap_or_else(|| panic!("no node {name}"))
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
    for file in ["scene.obj", "scene.mtl"] {
        fs::copy(obj.join(file), dir.join("Models/Tiny").join(file)).expect("copy");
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
    assert_eq!(one["translation"], json!([5.0, 0.0, 0.0]));
    // The layer marks the nodes that draw, never the actor's group: it would be told unplaced.
    assert_eq!(
        one["extras"],
        json!({"spatiallyLoaded":true,"actor":"chair-1"})
    );
    assert_eq!(named(&gltf, "chair-2")["matrix"][14], json!(9.0));
    let nodes = gltf["nodes"].as_array().expect("nodes");
    // chair-1's group keeps its child and its own transform.
    let group = one["children"][0].as_u64().expect("a child") as usize;
    assert_eq!(nodes[group]["name"], "Chair");
    assert_eq!(nodes[group]["translation"], json!([0, 1, 0]));
    let seat = &nodes[nodes[group]["children"][0].as_u64().expect("seat") as usize];
    assert_eq!(seat["name"], "Seat");
    assert_eq!(seat["extras"]["hlod"], "Far");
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

// Behaviour: what a world cannot place is refused with a stable code, naming the actor.
#[test]
fn a_world_refuses_what_it_cannot_place_naming_the_actor() {
    let dir = scratch("world", "refused");
    models(&dir);
    let skin = json!({"skins":[{"joints":[0]}]});
    model(
        &dir,
        "Models/Robot/robot.gltf",
        json!([{"name":"Robot","mesh":0}]),
        skin,
    );
    let grass = json!([{"mesh":0,"extensions":{"EXT_mesh_gpu_instancing":{"attributes":{}}}}]);
    model(&dir, "Models/Grass/grass.gltf", grass, json!({}));
    let hair = json!([{"mesh":0,"extensions":{"TRILLION3D_hair_strands":{}}}]);
    model(&dir, "Models/Hair/hair.gltf", hair, json!({}));
    let chair = "Models/Chair/chair.gltf";
    let cases = [
        (
            json!([{"id":"a","source":chair},{"id":"a","source":chair}]),
            "INVALID_WORLD",
            "\"a\"",
        ),
        (
            json!([{"id":"b","source":"../chair.gltf"}]),
            "INVALID_WORLD",
            "\"b\"",
        ),
        (
            json!([{"id":"c","source":"Models/None.gltf"}]),
            "INVALID_WORLD",
            "names no file",
        ),
        (
            json!([{"id":"d","source":chair,"settings":{"hlodLayer":"X"}}]),
            "INVALID_WORLD",
            "hlodLayer",
        ),
        (
            json!([{"id":"e","source":chair,"scale":[1,1]}]),
            "INVALID_WORLD",
            "\"e\"",
        ),
        (
            json!([{"id":"f","source":chair,"matrix":[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1],"scale":[1,1,1]}]),
            "INVALID_WORLD",
            "\"f\"",
        ),
        (
            json!([{"id":"g","source":"Models/Robot/robot.gltf"}]),
            "WORLD_ACTOR_UNSUPPORTED",
            "\"g\"",
        ),
        (
            json!([{"id":"h","source":"Models/Grass/grass.gltf"}]),
            "WORLD_ACTOR_UNSUPPORTED",
            "\"h\"",
        ),
        (json!([{"source":chair}]), "INVALID_WORLD", "actors[0].id"),
        (
            json!([{"id":"i","source":chair,"settings":{"spatiallyLoaded":"yes"}}]),
            "INVALID_WORLD",
            "\"i\"",
        ),
        (
            json!([{"id":"j","source":chair,"settings":{"hlod":3}}]),
            "INVALID_WORLD",
            "\"j\"",
        ),
        (
            json!([{"id":"k","source":"Models/Hair/hair.gltf"}]),
            "WORLD_ACTOR_UNSUPPORTED",
            "TRILLION3D_hair_strands",
        ),
    ];
    let cache = scratch("world", "refused-cache");
    for (actors, code, named) in cases {
        let source = world(&dir, actors.clone());
        let (got, message) = prepare(&source, &cache).expect_err("refused");
        assert_eq!(got, code, "{actors}: {message}");
        assert!(message.contains(named), "{actors}: {message}");
    }
    clean([dir, cache]);
}

// Behaviour: a node keeps the extensions that name no table of its model (a hidden node stays
// hidden), a model's embedded image keeps its `data:` URI while its files take the model's
// folder, a world's extension reads in any case, and a world holding a Unity scene among its
// models routes as the world.
#[test]
fn a_placed_model_keeps_its_hidden_nodes_and_embedded_images() {
    let dir = scratch("world", "kept");
    let hidden = json!([{"name":"Shown","mesh":0,"children":[1]},
        {"name":"Hidden","mesh":0,"extensions":{"KHR_node_visibility":{"visible":false}}}]);
    let images = json!({"images":[{"uri":"data:image/png;base64,AAAA"},{"uri":"wood.png"}]});
    model(&dir, "Models/Lamp/lamp.gltf", hidden, images);
    fs::create_dir_all(dir.join("Pack")).expect("directory");
    fs::write(
        dir.join("Pack/Demo.unity"),
        b"%YAML 1.1\n%TAG !u! tag:unity3d.com,2011:\n",
    )
    .expect("scene");
    let path = dir.join("Level.T3DWORLD");
    let world = json!({"format":"trillion3d-world-1","actors":[{"id":"lamp","source":"Models/Lamp/lamp.gltf"}]});
    fs::write(&path, serde_json::to_vec(&world).expect("json")).expect("world");
    let cache = scratch("world", "kept-cache");
    for source in [path.clone(), dir.clone()] {
        let gltf = prepare(&source, &cache).expect("the world converts");
        assert_eq!(
            named(&gltf, "Hidden")["extensions"]["KHR_node_visibility"]["visible"],
            json!(false)
        );
        let uris: Vec<_> = gltf["images"]
            .as_array()
            .expect("images")
            .iter()
            .map(|i| i["uri"].clone())
            .collect();
        assert_eq!(
            uris,
            [
                json!("data:image/png;base64,AAAA"),
                json!("Models/Lamp/wood.png")
            ]
        );
    }
    clean([dir, cache]);
}
