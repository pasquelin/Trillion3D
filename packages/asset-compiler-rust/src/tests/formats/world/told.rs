//! What a world leaves out of its actors, telling it, and the few things that stop it.
use super::*;

/// The models the cases place: a robot whose skin bends by a node its scene does not reach, a body,
/// a model declaring factor animation over a material blending an image, one requiring an extension
/// no reader implements, a world in a zip, a file no driver reads.
fn odd_models(dir: &Path) {
    models(dir);
    let away = json!({"skins":[{"joints":[1]}],"scenes":[{"nodes":[0]}]});
    let robot = json!([{"name":"Robot","mesh":0,"skin":0},{"name":"Away"}]);
    model(dir, "Models/Robot/robot.gltf", robot, away);
    let body = json!([{"name":"Body","mesh":0,
        "extensions":{"KHR_physics_rigid_bodies":{"motion":{}}}}]);
    model(dir, "Models/Body/body.gltf", body, json!({}));
    let pointer = json!({"extensionsUsed":["KHR_animation_pointer"],"images":[{"uri":"fade.png"}],
        "textures":[{"source":0}],
        "materials":[{"alphaMode":"BLEND","pbrMetallicRoughness":{"baseColorTexture":{"index":0}}}]});
    model(dir, "Models/Fade/fade.gltf", json!([{"mesh":0}]), pointer);
    let target = json!({"path":"pointer","extensions":{"KHR_animation_pointer":{"pointer":"/x"}}});
    let turn = json!({"sampler":0,"target":{"node":0,"path":"rotation"}});
    let clip = json!({"channels":[{"sampler":0,"target":target}, turn],
        "samplers":[{"input":0,"output":1}]});
    let pointed = json!({"extensionsUsed":["KHR_animation_pointer"],"animations":[clip]});
    model(
        dir,
        "Models/Pointed/pointed.gltf",
        json!([{"mesh":0}]),
        pointed,
    );
    let basisu = json!({"extensionsRequired":["KHR_texture_basisu"],
        "extensionsUsed":["KHR_texture_basisu"]});
    model(dir, "Models/Ktx/ktx.gltf", json!([{"mesh":0}]), basisu);
    let inner = json!({"format":"trillion3d-world-1","actors":[{"id":"i","source":"tri.gltf"}]});
    let tri = triangle_gltf(
        json!({"uri":"tri.bin","byteLength":48}),
        json!([{"mesh":0}]),
    );
    let (inner, tri, bin) = (inner.to_string(), tri.to_string(), triangle_bin());
    let entries = [
        Entry::stored("inner.t3dworld", inner.as_bytes()),
        Entry::stored("tri.gltf", tri.as_bytes()),
        Entry::stored("tri.bin", &bin),
    ];
    fs::write(dir.join("Models/pack.zip"), zip_bytes(&entries, false)).expect("zip");
    fs::write(dir.join("Models/notes.txt"), "notes").expect("text");
}

// Behaviour: an actor whose entry or model does not read is left out, told naming it and why, the
// rest of the world compiled: a source outside the world or naming no file, a transform that is
// not one, no id, a model requiring an extension no reader implements, a world in a zip, a file no
// driver reads.
#[test]
fn an_actor_that_does_not_read_is_left_out_told() {
    let dir = scratch("world", "left-out");
    odd_models(&dir);
    let cache = scratch("world", "left-out-cache");
    let chair = "Models/Chair/chair.gltf";
    let identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
    let cases = [
        (json!({"id":"b","source":"../chair.gltf"}), "\"b\""),
        (
            json!({"id":"c","source":"Models/None.gltf"}),
            "names no file",
        ),
        (json!({"id":"e","source":chair,"scale":[1,1]}), "\"e\""),
        (
            json!({"id":"f","source":chair,"matrix":identity,"scale":[1,1,1]}),
            "\"f\"",
        ),
        (json!({"source":chair}), "actors[0].id"),
        (
            json!({"id":"l","source":"Models/Ktx/ktx.gltf"}),
            "UNSUPPORTED_EXTENSION",
        ),
        (
            json!({"id":"z","source":"Models/pack.zip"}),
            "places models itself",
        ),
        (json!({"id":"n","source":"Models/notes.txt"}), "Accepted"),
    ];
    for (odd, word) in cases {
        let actors = json!([odd, {"id":"ok","source":chair}]);
        let (gltf, manifest) = told(&dir, &cache, actors.clone());
        assert!(
            tells(&manifest, "world-actor-left-out", &[word]),
            "{actors}: {manifest}"
        );
        let id = odd["id"].as_str().unwrap_or_default();
        assert!(of_actor(&gltf, id).is_empty(), "{actors}: left out");
        assert!(
            !of_actor(&gltf, "ok").is_empty(),
            "{actors}: the rest placed"
        );
        assert_eq!(manifest["source"]["counts"]["actors"], json!(1), "{actors}");
    }
    clean([dir, cache]);
}

// Behaviour: an actor is placed without what does not read, each told naming it: a setting the
// engine does not name or whose value does not read, a layer that is no text; what the world does
// not place yet — bodies, a declared factor animation over a blended image, a skin bending by a
// node its scene does not reach, whose nodes draw unbent.
#[test]
fn an_actor_is_placed_without_what_does_not_read() {
    let dir = scratch("world", "placed-without");
    odd_models(&dir);
    let cache = scratch("world", "placed-without-cache");
    let chair = "Models/Chair/chair.gltf";
    let dropped = "world-actor-setting-dropped";
    let content = "world-actor-content-dropped";
    let cases = [
        (
            json!({"id":"d","source":chair,"settings":{"hlodLayer":"X"}}),
            dropped,
            "hlodLayer",
        ),
        (
            json!({"id":"i","source":chair,"settings":{"spatiallyLoaded":"yes"}}),
            dropped,
            "\"i\"",
        ),
        (
            json!({"id":"j","source":chair,"settings":{"hlod":3}}),
            dropped,
            "\"j\"",
        ),
        (
            json!({"id":"g","source":"Models/Robot/robot.gltf"}),
            content,
            "node 1",
        ),
        (
            json!({"id":"h","source":"Models/Body/body.gltf"}),
            content,
            "KHR_physics_rigid_bodies",
        ),
        (
            json!({"id":"k","source":"Models/Fade/fade.gltf"}),
            content,
            "KHR_animation_pointer",
        ),
        (
            json!({"id":"p","source":"Models/Pointed/pointed.gltf"}),
            content,
            "channels",
        ),
    ];
    for (odd, code, word) in cases {
        let actors = json!([odd]);
        let (gltf, manifest) = told(&dir, &cache, actors.clone());
        assert!(tells(&manifest, code, &[word]), "{actors}: {manifest}");
        let id = odd["id"].as_str().expect("id");
        assert!(!of_actor(&gltf, id).is_empty(), "{actors}: placed");
    }
    let (gltf, _) = told(
        &dir,
        &cache,
        json!([{"id":"g","source":"Models/Robot/robot.gltf"}]),
    );
    assert!(named(&gltf, "Robot").get("skin").is_none(), "drawn unbent");
    let (gltf, _) = told(
        &dir,
        &cache,
        json!([{"id":"h","source":"Models/Body/body.gltf"}]),
    );
    assert!(
        named(&gltf, "Body").get("extensions").is_none(),
        "its body left out"
    );
    let actors = json!([{"id":"p","source":"Models/Pointed/pointed.gltf"}]);
    let (gltf, _) = told(&dir, &cache, actors);
    let channels = &gltf["animations"][0]["channels"];
    assert_eq!(
        channels.as_array().map(Vec::len),
        Some(1),
        "the pointer's left out: {channels}"
    );
    clean([dir, cache]);
}

// Behaviour: an id given to two actors stops the job, told before whatever else the second actor
// gets wrong.
#[test]
fn an_id_given_twice_stops_the_job() {
    let dir = scratch("world", "twice");
    models(&dir);
    let cache = scratch("world", "twice-cache");
    let chair = "Models/Chair/chair.gltf";
    let actors = json!([{"id":"a","source":chair},{"id":"a","source":"Models/none.gltf"}]);
    let (code, message) = prepare(&world(&dir, actors), &cache).expect_err("refused");
    assert_eq!(code, "INVALID_WORLD");
    assert!(message.contains("two actors"), "{message}");
    clean([dir, cache]);
}

// Behaviour: an empty id is no id, never one given twice: each actor giving it is left out, told
// as an actor without one, and the rest of the world is placed.
#[test]
fn empty_ids_leave_their_actors_out() {
    let dir = scratch("world", "empty-ids");
    models(&dir);
    let cache = scratch("world", "empty-ids-cache");
    let chair = "Models/Chair/chair.gltf";
    let actors = json!([{"id":"","source":chair},{"id":"","source":chair},
        {"id":"ok","source":chair}]);
    let (gltf, manifest) = told(&dir, &cache, actors);
    let left_out = "world-actor-left-out";
    assert_eq!(manifest["unsupported"][left_out], json!(2), "{manifest}");
    assert!(tells(&manifest, left_out, &["actors[1].id"]), "{manifest}");
    assert!(!of_actor(&gltf, "ok").is_empty());
    assert_eq!(manifest["source"]["counts"]["actors"], json!(1));
    clean([dir, cache]);
}
