//! A placed model's tables in the world: its Draco primitives, its primitives' ranks.
use super::*;

// Behaviour: a model placed after another names its own tables: its Draco primitives decoded,
// its displaced material's height map, its mesh's own height maps and its assembly's parts shifted
// to its own ranks.
#[test]
fn a_model_placed_second_names_its_own_tables() {
    let dir = scratch("world", "second");
    let textured =
        json!({"images":[{"uri":"a.png"}],"textures":[{"source":0}],"materials":[{"name":"A"}]});
    model(&dir, "Models/A/a.gltf", json!([{"mesh":0}]), textured);
    let displaced = json!({"images":[{"uri":"h.png"}],"textures":[{"source":0}],
        "materials":[{"name":"B","extras":{"displacement":{"tessellation":true,"texture":{"index":0}}}}],
        "meshes":[{"primitives":[{"attributes":{"POSITION":0},"indices":1}],
            "extras":{"displacementMaps":[{"texture":{"index":0}}]}}]});
    model(
        &dir,
        "Models/B/b.gltf",
        json!([{"name":"Bump","mesh":0}]),
        displaced,
    );
    let assembly = json!({"materials":[{"name":"C"}],"meshes":[
        {"primitives":[{"attributes":{"POSITION":0},"indices":1,"material":0}],
            "extras":{"material":"oak","node":7}},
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
    let source = |height: &Value| &gltf["textures"][height.as_u64().expect("a rank") as usize];
    let height = &b.expect("B")["extras"]["displacement"]["texture"]["index"];
    assert_eq!(source(height)["source"], json!(1));
    let bump = &gltf["meshes"][named(&gltf, "Bump")["mesh"].as_u64().expect("mesh") as usize];
    let own = &bump["extras"]["displacementMaps"][0]["texture"]["index"];
    assert_eq!(source(own)["source"], json!(1), "the mesh's own height map");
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
    let authored = json!({"material":"oak","node":7});
    assert_eq!(
        piece["extras"], authored,
        "an author's extras name no table"
    );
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
