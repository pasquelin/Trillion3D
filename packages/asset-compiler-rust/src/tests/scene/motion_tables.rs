//! A skinned, morphed and animated primitive: it joins the DAG, its pages carry its joints,
//! weights and targets, and the scene tables carry its skin and its clip, so the runtime deforms
//! it on the GPU without reading the scene's binary.
use super::*;
use crate::tests::scene::scene_tables::tables_of;

/// Appends `values` to the fixture's binary as one view and one accessor of `kind`.
fn push(gltf: &mut Value, bin: &mut Vec<u8>, values: &[f32], kind: &str, count: usize) -> usize {
    let offset = bin.len();
    for value in values {
        bin.extend_from_slice(&value.to_le_bytes());
    }
    let views = gltf["bufferViews"].as_array_mut().expect("views");
    views.push(json!({"buffer":0,"byteOffset":offset,"byteLength":values.len() * 4}));
    let view = views.len() - 1;
    let accessors = gltf["accessors"].as_array_mut().expect("accessors");
    accessors.push(json!({"bufferView":view,"componentType":5126,"type":kind,"count":count}));
    accessors.len() - 1
}

#[test]
fn a_skinned_morphed_animated_primitive_is_paged_and_its_motion_tabled() {
    let (root, mut options) = fixture();
    options.scope = "full".into();
    let mut bin = fs::read(options.source.join("mesh.bin")).expect("read bin");
    let mut gltf = read_gltf(&options);
    let joints = push(
        &mut gltf,
        &mut bin,
        &[0., 1., 0., 0., 1., 0., 0., 0., 0., 0., 0., 0.],
        "VEC4",
        3,
    );
    let weights = push(
        &mut gltf,
        &mut bin,
        &[0.5, 0.5, 0., 0., 1., 0., 0., 0., 1., 0., 0., 0.],
        "VEC4",
        3,
    );
    let target = push(
        &mut gltf,
        &mut bin,
        &[0., 0., 1., 0., 0., 1., 0., 0., 1.],
        "VEC3",
        3,
    );
    let mut ibm = [0.0f32; 32];
    for joint in 0..2 {
        for d in 0..4 {
            ibm[joint * 16 + d * 5] = 1.0;
        }
    }
    let ibm = push(&mut gltf, &mut bin, &ibm, "MAT4", 2);
    let times = push(&mut gltf, &mut bin, &[0.0, 1.0], "SCALAR", 2);
    let turns = push(
        &mut gltf,
        &mut bin,
        &[0., 0., 0., 1., 0., 0.707_106_77, 0., 0.707_106_77],
        "VEC4",
        2,
    );
    gltf["buffers"][0]["byteLength"] = json!(bin.len());
    fs::write(options.source.join("mesh.bin"), &bin).expect("write bin");
    gltf["meshes"][0]["primitives"][0]["attributes"]["JOINTS_0"] = json!(joints);
    gltf["meshes"][0]["primitives"][0]["attributes"]["WEIGHTS_0"] = json!(weights);
    gltf["meshes"][0]["primitives"][0]["targets"] = json!([{"POSITION":target}]);
    gltf["nodes"] = json!([{"mesh":0,"skin":0},{"name":"hip","children":[2]},{"name":"knee"}]);
    gltf["scenes"] = json!([{"nodes":[0,1]}]);
    gltf["skins"] = json!([{"inverseBindMatrices":ibm,"joints":[1,2],"skeleton":1}]);
    gltf["animations"] = json!([{"name":"bend","samplers":[{"input":times,"output":turns}],
        "channels":[{"sampler":0,"target":{"node":2,"path":"rotation"}}]}]);
    write_gltf(&options, &gltf, Some(&bin));
    let result = compile(&options, |_| {}).expect("compile");
    let primitive = &result["primitives"][0];
    assert_eq!(
        primitive["pass"], "exact-clusters",
        "skinned geometry joins the DAG"
    );
    let flags = primitive["pages"][0]["geometry"]["flags"]
        .as_u64()
        .expect("flags");
    assert_eq!(
        flags & 48,
        48,
        "the page carries the skin and the morph target"
    );
    let tables = tables_of(&options);
    assert_eq!(tables["nodes"][0]["skin"], json!(0));
    assert_eq!(tables["skins"][0]["joints"], json!([1, 2]));
    assert_eq!(tables["skins"][0]["skeleton"], json!(1));
    assert_eq!(tables["skins"][0]["inverseBindMatrices"][5], json!(1.0));
    let channel = &tables["animations"][0]["channels"][0];
    assert_eq!(tables["animations"][0]["name"], "bend");
    assert_eq!(
        (channel["node"].clone(), channel["path"].clone()),
        (json!(2), json!("rotation"))
    );
    assert_eq!(channel["interpolation"], "LINEAR");
    assert_eq!(channel["times"], json!([0.0, 1.0]));
    assert_eq!(
        channel["values"][5],
        json!(0.70710677),
        "the shortest decimal of the f32"
    );
    fs::remove_dir_all(root).expect("cleanup");
}

// Behaviour: a clip's events, as its animation's `extras.events` lays them (Unreal's notifies: a
// name, a time, a duration for a notify state), reach the scene tables by time, a window's
// duration kept and a zero one dropped, one past the clip's last key moved onto it (Unreal's
// `ClampNotifiesAtEndOfSequence`); one laid out otherwise is left out and told on the tables'
// event, the clip, its other events and the job going on; a clip with none carries no list. A
// `null` list or duration is none, as every value the compiler reads (`present`), and an event at
// −0 is one at 0, in the file's order among them.
#[test]
fn a_clips_events_reach_the_tables_by_time_and_one_laid_out_otherwise_is_told() {
    let (root, mut options) = fixture();
    options.scope = "full".into();
    let mut bin = fs::read(options.source.join("mesh.bin")).expect("read bin");
    let mut gltf = read_gltf(&options);
    // A last key no f32 holds exactly: the tables' shortest decimal of it is the clip's length.
    let times = push(&mut gltf, &mut bin, &[0.0, 1.2], "SCALAR", 2);
    let moves = push(&mut gltf, &mut bin, &[0., 0., 0., 0., 1., 0.], "VEC3", 2);
    gltf["buffers"][0]["byteLength"] = json!(bin.len());
    fs::write(options.source.join("mesh.bin"), &bin).expect("write bin");
    gltf["nodes"]
        .as_array_mut()
        .expect("nodes")
        .push(json!({"name": "hip"}));
    // The fixture declares no scene: its roots said outright, the hip the clips move among them — a
    // node the scene does not reach names no node in a split's tables (`renumber`).
    gltf["scenes"] = json!([{"nodes": [0, 1, 2]}]);
    let clip = |name: &str, extras: Value| {
        json!({"name": name, "samplers": [{"input": times, "output": moves}],
            "channels": [{"sampler": 0, "target": {"node": 2, "path": "translation"}}],
            "extras": extras})
    };
    let events = json!([
        {"name": "foot_right", "time": 0.75},
        {"name": "swing", "time": 0.5, "duration": 0.25},
        {"name": "foot_left", "time": 0.25, "duration": 0},
        {"name": "", "time": 0.1},
        {"name": "late", "time": -1},
        {"name": "long", "time": 0.5, "duration": "forever"},
        {"name": "mark", "time": 0.5},
        {"name": "land", "time": 1.5},
        {"name": "late", "time": 2, "duration": 0.5},
        {"name": "first", "time": 0},
        {"name": "nought", "time": -0.0},
        {"name": "step", "time": 0.5, "duration": null}
    ]);
    gltf["animations"] = json!([
        clip("walk", json!({"events": events})),
        clip("idle", json!({})),
        clip("run", json!({"events": {"name": "step"}})),
        clip("rest", json!({"events": null})),
    ]);
    write_gltf(&options, &gltf, Some(&bin));
    let told = std::sync::Mutex::new(Vec::new());
    let result = compile(&options, |event| {
        if event["phase"] == "tables" {
            told.lock().expect("told").push(event);
        }
    })
    .expect("compile");
    let directory = options.key_directory(result["key"].as_str().expect("key"));
    let tables = read_json(&directory.join("scene-tables.json"));
    assert_eq!(tables["version"], json!(12), "the tables that carry events");
    assert_eq!(
        tables["animations"][0]["events"],
        json!([
            {"name": "first", "time": 0.0},
            {"name": "nought", "time": 0.0},
            {"name": "foot_left", "time": 0.25},
            {"name": "swing", "time": 0.5, "duration": 0.25},
            {"name": "mark", "time": 0.5},
            {"name": "step", "time": 0.5},
            {"name": "foot_right", "time": 0.75},
            {"name": "land", "time": 1.2},
            {"name": "late", "time": 1.2, "duration": 0.5}
        ]),
        "by time, the file's order at one time — −0 as 0 —, a window's duration kept, a zero or \
         null one dropped, one past the last key at it"
    );
    let nought = tables["animations"][0]["events"][1]["time"].as_f64();
    assert_eq!(
        nought.map(f64::is_sign_positive),
        Some(true),
        "−0 written 0"
    );
    assert!(
        tables["animations"][1].get("events").is_none(),
        "a clip with none"
    );
    assert!(
        tables["animations"][2].get("events").is_none(),
        "a list that is none"
    );
    assert!(
        tables["animations"][3].get("events").is_none(),
        "a null list, none and untold"
    );
    let told = told.into_inner().expect("told");
    let warnings = (told.iter())
        .flat_map(|event| event["warnings"].as_array().into_iter().flatten())
        .filter(|warning| warning["code"] == "ANIMATION_EVENT_IGNORED")
        .map(|warning| warning["message"].clone())
        .collect::<Vec<_>>();
    let walk = "animation 0 (\"walk\"): extras.events";
    assert_eq!(
        warnings,
        [
            format!("{walk}[3] has no name: left out"),
            format!("{walk}[4] has no time of 0 s or more: left out"),
            format!("{walk}[5] has a duration other than 0 s or more: left out"),
            "animation 2 (\"run\"): extras.events is not a list: left out".to_string(),
        ]
    );
    fs::remove_dir_all(root).expect("cleanup");
}

// A channel of no node (glTF's `target.node` undefined, what the engine's glTF export writes for a
// clip of events alone) is no channel of the tables, its last key the clip's `length` and the
// bound of its events; a clip of a channel on a node, as ever.
#[test]
fn a_channel_of_no_node_keeps_the_clip_length_and_is_no_channel() {
    let (root, mut options) = fixture();
    options.scope = "full".into();
    let mut bin = fs::read(options.source.join("mesh.bin")).expect("read bin");
    let mut gltf = read_gltf(&options);
    let times = push(&mut gltf, &mut bin, &[0.0, 1.2], "SCALAR", 2);
    let rest = push(&mut gltf, &mut bin, &[0., 0., 0., 0., 0., 0.], "VEC3", 2);
    gltf["buffers"][0]["byteLength"] = json!(bin.len());
    fs::write(options.source.join("mesh.bin"), &bin).expect("write bin");
    let clip = |name: &str, target: Value| {
        json!({"name": name, "samplers": [{"input": times, "output": rest}],
            "channels": [{"sampler": 0, "target": target}],
            "extras": {"events": [{"name": "land", "time": 1.1}, {"name": "end", "time": 2}]}})
    };
    gltf["animations"] = json!([
        clip("events", json!({"path": "translation"})),
        clip("moving", json!({"node": 0, "path": "translation"})),
    ]);
    write_gltf(&options, &gltf, Some(&bin));
    let tables = tables_of(&options);
    let events = json!([{"name": "land", "time": 1.1}, {"name": "end", "time": 1.2}]);
    let held = &tables["animations"][0];
    assert_eq!(held["channels"], json!([]), "no channel of it");
    assert_eq!(held["length"], json!(1.2), "its last key the clip's length");
    assert_eq!(held["events"], events, "the bound of its events");
    let moving = &tables["animations"][1];
    assert_eq!(
        moving["channels"].as_array().map(Vec::len),
        Some(1),
        "a channel"
    );
    assert!(moving.get("length").is_none(), "as long as its last key");
    assert_eq!(moving["events"], events);
    fs::remove_dir_all(root).expect("cleanup");
}

// A key time that is no number, in a channel that moves a node, refuses the job by the name of what
// it read — the sampler's key times —, where it was told as a vertex position; no clip is tabled
// whose length would read 0 and pull its events there.
#[test]
fn a_key_time_that_is_no_number_is_refused_by_its_name() {
    let (root, mut options) = fixture();
    options.scope = "full".into();
    let mut bin = fs::read(options.source.join("mesh.bin")).expect("read bin");
    let mut gltf = read_gltf(&options);
    let times = push(&mut gltf, &mut bin, &[0.0, f32::INFINITY], "SCALAR", 2);
    let moves = push(&mut gltf, &mut bin, &[0.0; 6], "VEC3", 2);
    gltf["buffers"][0]["byteLength"] = json!(bin.len());
    fs::write(options.source.join("mesh.bin"), &bin).expect("write bin");
    gltf["animations"] = json!([{"name": "walk", "samplers": [{"input": times, "output": moves}],
        "channels": [{"sampler": 0, "target": {"node": 0, "path": "translation"}}],
        "extras": {"events": [{"name": "land", "time": 1}]}}]);
    write_gltf(&options, &gltf, Some(&bin));
    let error = compile(&options, |_| {}).expect_err("a key time of no number");
    assert_eq!(error.code, "NONFINITE_ATTRIBUTE", "{error:?}");
    assert!(
        error.message.contains("sampler.input is not finite"),
        "{error:?}"
    );
    fs::remove_dir_all(root).expect("cleanup");
}
