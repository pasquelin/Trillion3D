//! GlTF 2.0 §3.5: the document renders only one scene. Nodes and lights of
//! the others, and those no scene names, do not belong to what is compiled.
use super::*;

/// A direct glTF source compiled: a triangle, five nodes that instantiate it, a light on node 3,
/// the scene split the test wants to try and what `edit` changes; its kept nodes, its kept
/// triangles and the number of lights it published. Missing `scene` leaves the document without
/// a choice.
fn selected(
    scenes: Option<Value>,
    scene: Option<usize>,
    edit: impl FnOnce(&mut Value),
) -> (u64, u64, u64) {
    let (root, mut options) = fixture();
    let mut gltf = read_gltf(&options);
    let lamp = json!({"type":"point","color":[1.0,1.0,1.0],"intensity":10.0});
    gltf["nodes"] = json!([
        {"mesh":0},
        {"mesh":0},
        {"mesh":0},
        {"mesh":0,"extensions":{"KHR_lights_punctual":{"light":0}}},
        {"mesh":0},
    ]);
    gltf["extensions"] = json!({"KHR_lights_punctual":{"lights":[lamp]}});
    gltf["extensionsUsed"] = json!(["KHR_lights_punctual"]);
    if let Some(scenes) = scenes {
        gltf["scenes"] = scenes;
    }
    if let Some(scene) = scene {
        gltf["scene"] = json!(scene);
    }
    edit(&mut gltf);
    write_gltf(&options, &gltf, None);
    // Without a manifest, the folder is read as a direct glTF source: it is the
    // document itself, not a record written beside it, that says how many nodes it carries.
    fs::remove_file(options.source.join("manifest.json")).expect("source directe");
    options.scope = "full".into();
    let (result, directory) = compiled_folder(&options);
    let lights = read_json(&directory.join("lights.json"));
    fs::remove_dir_all(root).expect("cleanup");
    (
        result["selectedNodes"].as_u64().expect("nodes"),
        result["selectedTriangles"].as_u64().expect("triangles"),
        lights["count"].as_u64().expect("lamps"),
    )
}

/// Two scenes of two nodes each, the second's second carrying the light.
fn two_scenes() -> Option<Value> {
    Some(json!([{"nodes":[0,1]},{"nodes":[2,3]}]))
}

// Behaviour: `scene: 0` compiles only nodes reachable from scene 0's roots — one triangle per kept
// node. Scene 1's nodes, the light they carry and the orphan node stay out.
#[test]
fn only_the_selected_scene_is_compiled() {
    assert_eq!(selected(two_scenes(), Some(0), |_| {}), (2, 2, 0));
}

// Behaviour: the named scene takes its lights, and only those: node 3's light is in scene 1.
#[test]
fn the_named_scene_carries_its_own_lamps() {
    assert_eq!(selected(two_scenes(), Some(1), |_| {}), (2, 2, 1));
}

// Behaviour: a child follows its parent in the scene, even named by no root.
#[test]
fn the_children_of_the_scene_roots_follow() {
    let scenes = Some(json!([{"nodes":[0]},{"nodes":[2]}]));
    let child = |gltf: &mut Value| gltf["nodes"][0]["children"] = json!([1]);
    assert_eq!(selected(scenes, Some(0), child), (2, 2, 0));
}

// Behaviour: without `scene` or `scenes`, the document excludes no one — every
// root, therefore every node, is compiled. That is the contract of `compiler/source/nodes.rs`, `scene_roots`.
#[test]
fn without_scenes_every_root_is_compiled() {
    assert_eq!(selected(None, None, |_| {}), (5, 5, 1));
}
