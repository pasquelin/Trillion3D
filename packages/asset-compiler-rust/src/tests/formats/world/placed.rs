//! What a world places of a model beside its geometry — its lights, its cameras — and the model
//! paths, bytes and settings it reads, naming the actor.
use super::*;

/// The report the world's conversion of `source` writes, its counts by code.
pub(super) fn report(source: &Path, cache: &Path) -> Value {
    let directory = converted_by("world", source, cache).expect("the world converts");
    crate::tests::fixtures::read_json(&directory.join(crate::MANIFEST_POINTER))["unsupported"]
        .clone()
}

// Behaviour: a model's lights its nodes cite come with it, defined once, every actor's light node
// citing them, a profile named from the model's folder, one no node cites left out; its cameras
// are left out, counted for each actor; a null setting is none, hiding no node's own value.
#[test]
fn a_models_lights_come_with_it_and_its_cameras_are_counted_per_actor() {
    let dir = scratch("world", "placed");
    let first = json!([{"mesh":0,"extensions":{"KHR_lights_punctual":{"light":0}}}]);
    let spot = json!({"extensions":{"KHR_lights_punctual":{"lights":[{"type":"spot"}]}}});
    model(&dir, "Models/A/a.gltf", first, spot);
    let lamp = json!([{"name":"Bulb","mesh":0,"extensions":{"KHR_lights_punctual":{"light":1}},
        "extras":{"spatiallyLoaded":false}}, {"name":"Eye","camera":0}]);
    let point = json!({"type":"point","extras":{"iesProfile":"spot.ies"}});
    let lights = json!({"extensions":{"KHR_lights_punctual":{"lights":[{"type":"unused"},point]}},
        "cameras":[{"type":"perspective","perspective":{"yfov":1.0,"znear":0.1}}],
        "scenes":[{"nodes":[0,1]}]});
    model(&dir, "Models/Lamp/lamp.gltf", lamp, lights);
    let actors = json!([{"id":"a","source":"Models/A/a.gltf"},
        {"id":"l1","source":"Models/Lamp/lamp.gltf","settings":{"hlod":null,"spatiallyLoaded":null}},
        {"id":"l2","source":"Models/Lamp/lamp.gltf"}]);
    let (source, cache) = (world(&dir, actors), scratch("world", "placed-cache"));
    let gltf = prepare(&source, &cache).expect("the world converts");
    let profiled = json!({"type":"point","extras":{"iesProfile":"Models/Lamp/spot.ies"}});
    let lights = json!([{"type":"spot"}, profiled]);
    let world_lights = &gltf["extensions"]["KHR_lights_punctual"]["lights"];
    assert_eq!(world_lights, &lights, "each cited once");
    for actor in ["l1", "l2"] {
        let bulb = of_actor(&gltf, actor)
            .into_iter()
            .find(|n| n["name"] == "Bulb");
        let bulb = bulb.expect("bulb");
        let light = &bulb["extensions"]["KHR_lights_punctual"];
        assert_eq!(light, &json!({"light":1}), "{actor}");
        assert!(
            bulb["extras"].get("actorLayer").is_none(),
            "a null layer is none"
        );
        let own = &bulb["extras"]["spatiallyLoaded"];
        assert_eq!(own, &json!(false), "a null setting hides nothing");
    }
    assert_eq!(report(&source, &cache)["camera-unsupported"], json!(2));
    clean([dir, cache]);
}

// Behaviour: a model path that a link leads outside the world's directory leaves the actor out,
// told, as one that leaves it by name.
#[cfg(unix)]
#[test]
fn a_link_leading_outside_the_world_leaves_its_actor_out() {
    let (dir, outside) = (scratch("world", "linked"), scratch("world", "outside"));
    model(&outside, "chair.gltf", json!([{"mesh":0}]), json!({}));
    model(&dir, "Models/Ok/ok.gltf", json!([{"mesh":0}]), json!({}));
    std::os::unix::fs::symlink(outside.join("chair.gltf"), dir.join("Models/chair.gltf"))
        .expect("link");
    let actors = json!([{"id":"c","source":"Models/chair.gltf"},
        {"id":"ok","source":"Models/Ok/ok.gltf"}]);
    let (gltf, manifest) = told(&dir, &outside.join("cache"), actors);
    let words = ["\"c\"", "leads outside"];
    assert!(
        tells(&manifest, "world-actor-left-out", &words),
        "{manifest}"
    );
    assert!(of_actor(&gltf, "c").is_empty());
    clean([dir, outside]);
}

// Behaviour: one file reached by two spellings — a link under the world's folder among them — is
// one model, read once: its meshes shared by both actors.
#[cfg(unix)]
#[test]
fn a_model_reached_by_a_link_is_read_once() {
    let dir = scratch("world", "spelt");
    model(
        &dir,
        "Models/chair.gltf",
        json!([{"name":"Seat","mesh":0}]),
        json!({}),
    );
    std::os::unix::fs::symlink(dir.join("Models/chair.gltf"), dir.join("Models/seat.gltf"))
        .expect("link");
    let actors = json!([{"id":"a","source":"Models/chair.gltf"},
        {"id":"b","source":"Models/seat.gltf"}]);
    let cache = scratch("world", "spelt-cache");
    let gltf = prepare(&world(&dir, actors), &cache).expect("the world converts");
    assert_eq!(
        gltf["meshes"].as_array().map(Vec::len),
        Some(1),
        "read once"
    );
    let seats: Vec<_> = (gltf["nodes"].as_array().expect("nodes").iter())
        .filter(|n| n["name"] == "Seat")
        .collect();
    assert_eq!((seats.len(), &seats[0]["mesh"]), (2, &seats[1]["mesh"]));
    clean([dir, cache]);
}

// Behaviour: a model a link names from another folder is read where it really lies: its buffer
// beside it, its images named from its folder.
#[cfg(unix)]
#[test]
fn a_linked_model_is_read_where_it_lies() {
    let dir = scratch("world", "linked-far");
    let wood = json!({"images":[{"uri":"wood.png"}]});
    model(&dir, "Models/Chair/chair.gltf", json!([{"mesh":0}]), wood);
    fs::create_dir_all(dir.join("Props")).expect("directory");
    std::os::unix::fs::symlink(
        dir.join("Models/Chair/chair.gltf"),
        dir.join("Props/seat.gltf"),
    )
    .expect("link");
    let cache = scratch("world", "linked-far-cache");
    let source = world(&dir, json!([{"id":"s","source":"Props/seat.gltf"}]));
    let gltf = prepare(&source, &cache).expect("the world converts");
    assert_eq!(gltf["images"][0]["uri"], json!("Models/Chair/wood.png"));
    clean([dir, cache]);
}

// Behaviour: a node's volume comes with it, its file named from its model's folder.
#[test]
fn a_nodes_volume_is_named_from_its_model() {
    let dir = scratch("world", "volume");
    let volume = json!({"TRILLION3D_sparse_volume":{"uri":"smoke.vdb"}});
    let smoke = json!([{"name":"Smoke","extensions":volume},{"mesh":0}]);
    let scenes = json!({"scenes":[{"nodes":[0,1]}]});
    model(&dir, "Models/Smoke/smoke.gltf", smoke, scenes);
    let cache = scratch("world", "volume-cache");
    let source = world(&dir, json!([{"id":"s","source":"Models/Smoke/smoke.gltf"}]));
    let gltf = prepare(&source, &cache).expect("the world converts");
    let volume = &named(&gltf, "Smoke")["extensions"]["TRILLION3D_sparse_volume"];
    assert_eq!(volume, &json!({"uri":"Models/Smoke/smoke.vdb"}));
    clean([dir, cache]);
}

// Behaviour: a model naming a row it does not hold — a node's mesh or skin, a skin's inverse binds
// or joints, a primitive's attribute — does not read, as compiling it alone refuses it, where the
// pour would drop the rank: its actor is left out, told, and nothing of it stays in the world, its
// rows taken back; a light it lacks names none of the world's, which the compile counts as it
// counts it alone.
#[test]
fn a_model_naming_what_it_lacks_leaves_its_actor_out() {
    let dir = scratch("world", "dangling");
    let cache = scratch("world", "dangling-cache");
    model(&dir, "Models/Ok/ok.gltf", json!([{"mesh":0}]), json!({}));
    let broken = json!({"meshes":[{"primitives":[{"attributes":{"POSITION":99}}]}]});
    let binds = json!({"skins":[{"joints":[0],"inverseBindMatrices":99}]});
    let joints = json!({"skins":[{"joints":[999]}]});
    for (node, more, named) in [
        (json!({"mesh":7}), json!({}), "nodes[0]"),
        (json!({"mesh":0,"skin":2}), json!({}), "nodes[0]"),
        (json!({"mesh":0,"skin":0}), binds, "skins[0]"),
        (json!({"mesh":0,"skin":0}), joints, "skins[0]"),
        (json!({"mesh":0}), broken, "meshes[0]"),
    ] {
        model(&dir, "Models/Odd/odd.gltf", json!([node]), more);
        let actors = json!([{"id":"o","source":"Models/Odd/odd.gltf"},
            {"id":"ok","source":"Models/Ok/ok.gltf"}]);
        let (gltf, manifest) = told(&dir, &cache, actors);
        let words = ["\"o\"", named];
        assert!(
            tells(&manifest, "world-actor-left-out", &words),
            "{manifest}"
        );
        assert!(of_actor(&gltf, "o").is_empty() && !of_actor(&gltf, "ok").is_empty());
        if named == "meshes[0]" {
            assert_eq!(
                gltf["meshes"].as_array().map(Vec::len),
                Some(1),
                "rows taken back"
            );
        }
    }
    let lamp = json!([{"name":"Lamp","mesh":0,"extensions":{"KHR_lights_punctual":{"light":3}}}]);
    model(&dir, "Models/Odd/odd.gltf", lamp, json!({}));
    let source = world(&dir, json!([{"id":"o","source":"Models/Odd/odd.gltf"}]));
    let gltf = prepare(&source, &cache).expect("the world converts");
    let light = &named(&gltf, "Lamp")["extensions"]["KHR_lights_punctual"]["light"];
    assert_eq!(light, &json!(u64::MAX), "names none of the world's");
    clean([dir, cache]);
}

// Behaviour: a model left out once poured — its hierarchy does not compose, or its first placing
// names a row it lacks after its lights joined the world's — leaves nothing of it: its bytes, rows
// and lights taken back, the world written byte for byte as without it.
#[test]
fn a_model_left_out_once_poured_leaves_nothing_in_the_world() {
    let dir = scratch("world", "taken-back");
    let cache = scratch("world", "taken-back-cache");
    model(&dir, "Models/Ok/ok.gltf", json!([{"mesh":0}]), json!({}));
    let ok = json!({"id":"ok","source":"Models/Ok/ok.gltf"});
    let written = |actors: Value| {
        let source = world(&dir, actors);
        let directory = converted_by("world", &source, &cache).expect("the world converts");
        ["model.gltf", "model.bin"].map(|file| fs::read(directory.join(file)).expect("written"))
    };
    let alone = written(json!([ok]));
    let lights = json!({"KHR_lights_punctual":{"lights":[{"type":"point"}]}});
    let lamp = json!({"mesh":7,"extensions":{"KHR_lights_punctual":{"light":0}}});
    let cases = [
        (
            json!([{"mesh":0,"children":[1]},{"children":[0]}]),
            json!({}),
        ),
        (json!([lamp]), json!({"extensions": lights})),
    ];
    let kept: Vec<String> = (cases.into_iter())
        .filter_map(|(nodes, more)| {
            model(&dir, "Models/Odd/odd.gltf", nodes.clone(), more);
            let both = written(json!([{"id":"o","source":"Models/Odd/odd.gltf"}, ok]));
            (both != alone).then(|| nodes.to_string())
        })
        .collect();
    assert!(kept.is_empty(), "the world holds something of {kept:?}");
    clean([dir, cache]);
}

// Behaviour: a model declaring that its clips write materials' factors, over no material blending
// an image, is placed: nothing of it fades, the declaration keeping no blend the world would lose.
#[test]
fn a_declared_pointer_over_no_fading_material_is_placed() {
    let dir = scratch("world", "declared");
    let declared = json!({"extensionsUsed":["KHR_animation_pointer"]});
    model(
        &dir,
        "Models/Plain/plain.gltf",
        json!([{"mesh":0}]),
        declared,
    );
    let cache = scratch("world", "declared-cache");
    let source = world(&dir, json!([{"id":"p","source":"Models/Plain/plain.gltf"}]));
    prepare(&source, &cache).expect("the world converts");
    clean([dir, cache]);
}

// Behaviour: a node extension the compile never reads is dropped, as compiling the model alone
// ignores it: the model is placed.
#[test]
fn an_extension_the_compile_never_reads_is_dropped() {
    let dir = scratch("world", "inert");
    let nodes = json!([{"name":"Far","mesh":0,"extensions":{"MSFT_lod":{"ids":[]}}}]);
    model(&dir, "Models/Lod/lod.gltf", nodes, json!({}));
    let actors = json!([{"id":"l","source":"Models/Lod/lod.gltf"}]);
    let cache = scratch("world", "inert-cache");
    let gltf = prepare(&world(&dir, actors), &cache).expect("the world converts");
    assert!(named(&gltf, "Far").get("extensions").is_none());
    clean([dir, cache]);
}

// Behaviour: a placed model is known by its bytes and its buffer files': a model whose `.bin`
// alone changes gives the world another conversion, never the old one's.
#[test]
fn a_model_whose_buffer_changes_gives_another_world() {
    let dir = scratch("world", "keyed");
    models(&dir);
    let source = world(&dir, json!([{"id":"t","source":"Models/Table/table.gltf"}]));
    let cache = scratch("world", "keyed-cache");
    let converted = |cache: &Path| converted_by("world", &source, cache).expect("converts");
    let before = converted(&cache);
    let mut bin = fs::read(dir.join("Models/Table/table.bin")).expect("binary");
    bin[0] ^= 1;
    fs::write(dir.join("Models/Table/table.bin"), bin).expect("binary");
    assert_ne!(converted(&cache), before);
    clean([dir, cache]);
}
