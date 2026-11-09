//! What a placed model keeps, where a world's actor writes its HLOD layer, and the settings and
//! hierarchies it refuses or mends, naming the actor.
use super::*;

// Behaviour: every node an actor pours carries its layer, no mark — the partition takes it where an
// object stands, never telling a hidden, morphed or simulated one —, its own mark replaced; a scene
// root that is another node's child stands under it alone.
#[test]
fn every_poured_node_carries_the_actors_layer_and_a_root_child_has_one_parent() {
    let dir = scratch("world", "marks");
    let nodes = json!([
        {"name":"Shown","mesh":0,"children":[1,2],"extras":{"hlod":"Near","actorLayer":"Old"}},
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
    let actors = json!([{"id":"lamp","source":"Models/Lamp/lamp.gltf","settings":{"hlod":"Far"}},
        {"id":"bare","source":"Models/Lamp/lamp.gltf"}]);
    let source = world(&dir, actors);
    let cache = scratch("world", "marks-cache");
    let gltf = prepare(&source, &cache).expect("the world converts");
    for node in ["lamp", "Shown", "Hidden", "Morphed", "Flag"] {
        let extras = &named(&gltf, node)["extras"];
        assert_eq!(extras["actorLayer"], "Far", "{node}");
        assert!(extras.get("hlod").is_none(), "{node}: no mark");
    }
    // An actor naming no layer keeps its nodes' own marks, never a layer they carry from a world.
    let shown = of_actor(&gltf, "bare")
        .into_iter()
        .find(|n| n["name"] == "Shown");
    let extras = &shown.expect("bare's Shown")["extras"];
    assert_eq!(
        (&extras["hlod"], extras.get("actorLayer")),
        (&json!("Near"), None)
    );
    let lamp = named(&gltf, "lamp");
    let roots = lamp["children"].as_array().expect("children").len();
    assert_eq!(roots, 2, "Shown and Flag, Morphed under Shown alone");
    clean([dir, cache]);
}

// Behaviour: an actor's settings hold only an object's own settings, each value read as the
// compile reads a node's: a rule list or a value that does not read is left out of the actor,
// told; a model node's own setting that does not read is left out of an actor that does not
// replace it, told, the actor's value placed where it does.
#[test]
fn an_actor_names_only_its_own_settings() {
    let dir = scratch("world", "settings");
    models(&dir);
    let chair = "Models/Chair/chair.gltf";
    let cache = scratch("world", "settings-cache");
    let dropped = "world-actor-setting-dropped";
    for settings in [
        json!({"objects":[{"match":"Seat","spatiallyLoaded":false}]}),
        json!({"drawDistance":"far"}),
        json!({"runtimeGrid":7}),
    ] {
        let actors = json!([{"id":"m","source":chair,"settings":settings}]);
        let (gltf, manifest) = told(&dir, &cache, actors);
        assert!(
            tells(&manifest, dropped, &["world actor \"m\""]),
            "{settings}: {manifest}"
        );
        let seat = &named(&gltf, "Seat")["extras"];
        let given = settings.as_object().expect("settings").keys();
        assert!(
            given.into_iter().all(|key| seat.get(key).is_none()),
            "{settings}: {seat}"
        );
    }
    let odd = json!([{"name":"Odd","mesh":0,"extras":{"spatiallyLoaded":"yes"}}]);
    model(&dir, "Models/Odd/odd.gltf", odd, json!({}));
    let actors =
        |settings: Value| json!([{"id":"o","source":"Models/Odd/odd.gltf","settings":settings}]);
    let (replaced, manifest) = told(&dir, &cache, actors(json!({"spatiallyLoaded":true})));
    let odd = named(&replaced, "Odd")["extras"]["spatiallyLoaded"].clone();
    assert_eq!(odd, json!(true), "the actor's value");
    assert!(manifest["unsupported"].get(dropped).is_none(), "{manifest}");
    let (gltf, manifest) = told(&dir, &cache, actors(json!({})));
    assert!(
        tells(&manifest, dropped, &["\"o\"", "node Odd"]),
        "{manifest}"
    );
    assert!(named(&gltf, "Odd")["extras"]
        .get("spatiallyLoaded")
        .is_none());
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
    let lamp = json!([{"id":"lamp","source":"Models/Lamp/lamp.gltf"}]);
    let path = world_at(&dir.join("Level.T3DWORLD"), lamp);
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

// Behaviour: a scene root under a node the scene does not reach heads the actor's nodes, under a
// frame holding the transforms above it as the model alone composes them, never
// the world's root; a model node's own setting that does not read is left out, told naming the
// actor and the node; a world placing a world says so.
#[test]
fn a_model_root_under_an_unreached_node_stays_under_its_actor() {
    let dir = scratch("world", "unreached");
    let nodes =
        json!([{"name":"Away","children":[1],"translation":[10,0,0]},{"name":"Lamp","mesh":0}]);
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
    // Under a frame holding what lies above it, as the model alone places it: 10 m along x.
    let children = named(&gltf, "lamp")["children"]
        .as_array()
        .expect("children")
        .clone();
    assert_eq!(children.len(), 1);
    let frame = &gltf["nodes"][children[0].as_u64().expect("frame") as usize];
    assert_eq!(frame["matrix"][12], json!(10.0), "{frame}");
    let lamp = &gltf["nodes"][frame["children"][0].as_u64().expect("lamp") as usize];
    assert_eq!(lamp["name"], "Lamp");
    let (_, manifest) = told(
        &dir,
        &cache,
        json!([{"id":"bad","source":"Models/Bad/bad.gltf"}]),
    );
    let words = ["world actor \"bad\"", "Bad"];
    assert!(
        tells(&manifest, "world-actor-setting-dropped", &words),
        "{manifest}"
    );
    let inner = world(&dir.join("Models"), json!([]));
    let lamp = json!({"id":"ok","source":"Models/Lamp/lamp.gltf"});
    let outer = json!([{"id":"w","source":"Models/world.t3dworld"}, lamp]);
    world_at(&dir.join("outer.t3dworld"), outer);
    fs::remove_file(dir.join("world.t3dworld")).expect("one world at the top");
    assert!(inner.is_file());
    let manifest = |path: &Path| {
        let directory = converted_by("world", path, &cache).expect("the world converts");
        crate::tests::fixtures::read_json(&directory.join("manifest.json"))
    };
    let nested = ["places models itself"];
    let left_out = |manifest: &Value| tells(manifest, "world-actor-left-out", &nested);
    assert!(left_out(&manifest(&dir.join("outer.t3dworld"))));
    // Nor a Unity scene: a world and a scene naming each other would place each other forever.
    fs::write(
        dir.join("Models/Main.unity"),
        b"%YAML 1.1\n%TAG !u! tag:unity3d.com,2011:\n",
    )
    .expect("scene");
    let outer = json!([{"id":"u","source":"Models/Main.unity"}, lamp]);
    world_at(&dir.join("outer.t3dworld"), outer);
    assert!(left_out(&manifest(&dir.join("outer.t3dworld"))));
    clean([dir, cache]);
}
