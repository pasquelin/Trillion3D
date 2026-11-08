//! What a placed model keeps, where a world's actor writes its HLOD layer, and the settings and
//! hierarchies it refuses or mends, naming the actor.
use super::*;

// Behaviour: the layer marks the nodes that draw still, never a hidden, morphed or simulated one,
// which no cell would place; a scene root that is another node's child stands under it alone.
#[test]
fn the_layer_marks_the_still_drawn_nodes_and_a_root_child_has_one_parent() {
    let dir = scratch("world", "marks");
    let nodes = json!([
        {"name":"Shown","mesh":0,"children":[1,2]},
        {"name":"Hidden","mesh":0,"extensions":{"KHR_node_visibility":{"visible":false}}},
        {"name":"Morphed","mesh":0,"weights":[0.5]},
        {"name":"Flag","mesh":0,"extras":{"physics":{"type":"cloth"}}},
    ]);
    model(
        &dir,
        "Models/Lamp/lamp.gltf",
        nodes,
        json!({"scenes":[{"nodes":[0,2,3]}]}),
    );
    let actors = json!([{"id":"lamp","source":"Models/Lamp/lamp.gltf","settings":{"hlod":"Far"}}]);
    let source = world(&dir, actors);
    let cache = scratch("world", "marks-cache");
    let gltf = prepare(&source, &cache).expect("the world converts");
    assert_eq!(named(&gltf, "Shown")["extras"]["hlod"], "Far");
    assert!(named(&gltf, "Hidden")["extras"].get("hlod").is_none());
    assert!(named(&gltf, "Morphed")["extras"].get("hlod").is_none());
    assert!(
        named(&gltf, "Flag")["extras"].get("hlod").is_none(),
        "a soft body moves"
    );
    let lamp = named(&gltf, "lamp");
    let roots = lamp["children"].as_array().expect("children").len();
    assert_eq!(roots, 2, "Shown and Flag, Morphed under Shown alone");
    clean([dir, cache]);
}

// Behaviour: an actor's settings hold only an object's own settings, each value read as the
// compile reads a node's: a rule list or a value that does not read is the actor's refusal.
#[test]
fn an_actor_names_only_its_own_settings() {
    let dir = scratch("world", "settings");
    models(&dir);
    let chair = "Models/Chair/chair.gltf";
    let cache = scratch("world", "settings-cache");
    for settings in [
        json!({"objects":[{"match":"Seat","spatiallyLoaded":false}]}),
        json!({"drawDistance":"far"}),
        json!({"runtimeGrid":7}),
    ] {
        let source = world(&dir, json!([{"id":"m","source":chair,"settings":settings}]));
        let (code, message) = prepare(&source, &cache).expect_err("refused");
        assert_eq!(code, "INVALID_WORLD", "{settings}: {message}");
        assert!(
            message.starts_with("world actor \"m\""),
            "{settings}: {message}"
        );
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

// Behaviour: a scene root under a node the scene does not reach heads the actor's nodes, never
// the world's root; a model node's own setting that does not read refuses the actor, naming the
// node; a world placing a world says so.
#[test]
fn a_model_root_under_an_unreached_node_stays_under_its_actor() {
    let dir = scratch("world", "unreached");
    let nodes = json!([{"name":"Away","children":[1]},{"name":"Lamp","mesh":0}]);
    model(
        &dir,
        "Models/Lamp/lamp.gltf",
        nodes,
        json!({"scenes":[{"nodes":[1]}]}),
    );
    let bad = json!([{"name":"Bad","mesh":0,"extras":{"spatiallyLoaded":"yes"}}]);
    model(&dir, "Models/Bad/bad.gltf", bad, json!({}));
    let cache = scratch("world", "unreached-cache");
    let source = world(
        &dir,
        json!([{"id":"lamp","source":"Models/Lamp/lamp.gltf"}]),
    );
    let gltf = prepare(&source, &cache).expect("the world converts");
    let roots = gltf["scenes"][0]["nodes"].as_array().expect("roots").len();
    assert_eq!(roots, 1, "the actor alone stands at the root");
    assert_eq!(
        named(&gltf, "lamp")["children"]
            .as_array()
            .expect("children")
            .len(),
        1
    );
    let source = world(&dir, json!([{"id":"bad","source":"Models/Bad/bad.gltf"}]));
    let (_, message) = prepare(&source, &cache).expect_err("refused");
    assert!(
        message.starts_with("world actor \"bad\"") && message.contains("Bad"),
        "{message}"
    );
    let inner = world(&dir.join("Models"), json!([]));
    let outer = json!([{"id":"w","source":"Models/world.t3dworld"}]);
    fs::write(
        dir.join("outer.t3dworld"),
        serde_json::to_vec(&json!({"format":"trillion3d-world-1","actors":outer})).expect("json"),
    )
    .expect("outer");
    fs::remove_file(dir.join("world.t3dworld")).expect("one world at the top");
    assert!(inner.is_file());
    let (_, message) = prepare(&dir.join("outer.t3dworld"), &cache).expect_err("refused");
    assert!(message.contains("places models itself"), "{message}");
    // Nor a Unity scene: a world and a scene naming each other would place each other forever.
    fs::write(
        dir.join("Models/Main.unity"),
        b"%YAML 1.1\n%TAG !u! tag:unity3d.com,2011:\n",
    )
    .expect("scene");
    let outer = json!([{"id":"u","source":"Models/Main.unity"}]);
    fs::write(
        dir.join("outer.t3dworld"),
        serde_json::to_vec(&json!({"format":"trillion3d-world-1","actors":outer})).expect("json"),
    )
    .expect("outer");
    let (_, message) = prepare(&dir.join("outer.t3dworld"), &cache).expect_err("refused");
    assert!(message.contains("places models itself"), "{message}");
    clean([dir, cache]);
}

// Behaviour: a model placed after another names its own tables: its Draco primitives decoded,
// its displaced material's height map and its assembly's parts shifted to its own ranks.
#[test]
fn a_model_placed_second_names_its_own_tables() {
    let dir = scratch("world", "second");
    let textured =
        json!({"images":[{"uri":"a.png"}],"textures":[{"source":0}],"materials":[{"name":"A"}]});
    model(&dir, "Models/A/a.gltf", json!([{"mesh":0}]), textured);
    let displaced = json!({"images":[{"uri":"h.png"}],"textures":[{"source":0}],
        "materials":[{"name":"B","extras":{"displacement":{"tessellation":true,"texture":{"index":0}}}}]});
    model(&dir, "Models/B/b.gltf", json!([{"mesh":0}]), displaced);
    let assembly = json!({"materials":[{"name":"C"}],"meshes":[
        {"primitives":[{"attributes":{"POSITION":0},"indices":1,"material":0}]},
        {"primitives":[],"extras":{"assembly":{"parts":[{"mesh":0,"materialRemap":[0,null]}]}}}]});
    model(
        &dir,
        "Models/C/c.gltf",
        json!([{"name":"Kit","mesh":1}]),
        assembly,
    );
    let boxes = golden_dir("gltf/compressed-box");
    fs::create_dir_all(dir.join("Models/Box")).expect("directory");
    for file in ["Box.gltf", "Box.bin"] {
        fs::copy(boxes.join(file), dir.join("Models/Box").join(file)).expect("copy");
    }
    let actors = json!([{"id":"a","source":"Models/A/a.gltf"},{"id":"b","source":"Models/B/b.gltf"},
        {"id":"c","source":"Models/C/c.gltf"},{"id":"box","source":"Models/Box/Box.gltf"}]);
    let cache = scratch("world", "second-cache");
    let gltf = prepare(&world(&dir, actors), &cache).expect("the world converts");
    let b = gltf["materials"]
        .as_array()
        .expect("materials")
        .iter()
        .find(|m| m["name"] == "B");
    let height = &b.expect("B")["extras"]["displacement"]["texture"]["index"];
    assert_eq!(
        gltf["textures"][height.as_u64().expect("a rank") as usize]["source"],
        json!(1)
    );
    let kit = &gltf["meshes"][named(&gltf, "Kit")["mesh"].as_u64().expect("mesh") as usize];
    let part = &kit["extras"]["assembly"]["parts"][0];
    let c = gltf["materials"]
        .as_array()
        .expect("materials")
        .iter()
        .position(|m| m["name"] == "C");
    assert_eq!(part["materialRemap"], json!([c.expect("C"), null]));
    let piece = &gltf["meshes"][part["mesh"].as_u64().expect("part mesh") as usize];
    assert_eq!(piece["primitives"][0]["material"], json!(c.expect("C")));
    let text = serde_json::to_string(&gltf).expect("json");
    assert!(
        !text.contains("KHR_draco_mesh_compression"),
        "the box is decoded"
    );
    clean([dir, cache]);
}

// Behaviour: a poured mesh keeps its primitives in their ranks, lines among them, as a scene binds
// its materials by rank; the compile leaves the lines out later, counted.
#[test]
fn a_poured_mesh_keeps_its_primitives_ranks() {
    let dir = scratch("world", "ranks");
    let triangles = json!({"attributes":{"POSITION":0},"indices":1});
    let lines = json!({"attributes":{"POSITION":0},"mode":1});
    let meshes = json!({"meshes":[{"primitives":[triangles, lines, triangles]}]});
    model(
        &dir,
        "Models/Mix/mix.gltf",
        json!([{"name":"Mix","mesh":0}]),
        meshes,
    );
    let cache = scratch("world", "ranks-cache");
    let source = world(&dir, json!([{"id":"mix","source":"Models/Mix/mix.gltf"}]));
    let gltf = prepare(&source, &cache).expect("the world converts");
    let mesh = &gltf["meshes"][named(&gltf, "Mix")["mesh"].as_u64().expect("mesh") as usize];
    let modes: Vec<_> = mesh["primitives"]
        .as_array()
        .expect("primitives")
        .iter()
        .map(|p| p["mode"].clone())
        .collect();
    assert_eq!(modes, [Value::Null, json!(1), Value::Null]);
    clean([dir, cache]);
}
