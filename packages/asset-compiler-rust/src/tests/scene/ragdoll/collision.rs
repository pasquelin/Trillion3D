//! A skinned model's collision is its ragdoll, as an Unreal skeletal mesh's is its physics asset
//! (`physics_cook/skinned.rs`): its compile publishes the ragdoll fitted to its skin, and its
//! `physics.json` holds no collider of the skinned primitive nor any static placement by the
//! skinned node, while a floor drawn as it stands beside it keeps both.
use super::compiled::same;
use super::mesh::{floats, push};
use super::*;

/// A 4 m floor at the humanoid's feet, two triangles facing up, drawn by a node of its own.
fn floor(body: &mut Humanoid) -> usize {
    let (gltf, bin) = (&mut body.gltf, &mut body.bin);
    let corners = [
        [-2.0, 0.0, -2.0],
        [2.0, 0.0, -2.0],
        [2.0, 0.0, 2.0],
        [-2.0, 0.0, 2.0],
    ];
    let position = push(gltf, bin, floats(corners.concat()), (5126, "VEC3", 4));
    gltf["accessors"][position]["min"] = json!([-2.0, 0.0, -2.0]);
    gltf["accessors"][position]["max"] = json!([2.0, 0.0, 2.0]);
    let bytes = [0u32, 2, 1, 0, 3, 2]
        .iter()
        .flat_map(|i| i.to_le_bytes())
        .collect();
    let indices = push(gltf, bin, bytes, (5125, "SCALAR", 6));
    let primitive = json!({"attributes": {"POSITION": position}, "indices": indices});
    gltf["meshes"]
        .as_array_mut()
        .expect("meshes")
        .push(json!({"primitives": [primitive]}));
    let nodes = gltf["nodes"].as_array_mut().expect("nodes");
    nodes.push(json!({"name": "Floor", "mesh": 1}));
    let node = nodes.len() - 1;
    gltf["scenes"][0]["nodes"]
        .as_array_mut()
        .expect("roots")
        .push(json!(node));
    gltf["buffers"][0]["byteLength"] = json!(bin.len());
    node
}

/// A full-scope compile of `body`: the tables and the `physics.json` it publishes.
fn compiled_physics(body: &Humanoid) -> (Value, Value) {
    let (root, mut options) = fixture();
    options.scope = "full".into();
    fs::write(options.source.join("mesh.bin"), &body.bin).expect("write bin");
    write_gltf(&options, &body.gltf, Some(&body.bin));
    let result = compile(&options, |_| {}).expect("compile");
    let directory = options.key_directory(result["key"].as_str().expect("key"));
    let read = |file: &str| read_json(&directory.join(file));
    let published = (
        read("scene-tables.json"),
        read(crate::physics_cook::PHYSICS_FILE),
    );
    fs::remove_dir_all(root).expect("cleanup");
    published
}

// Behaviour: the humanoid's skinned body cooks no collider and places none — its ragdoll, fitted as
// without the floor, is its collision —; the floor beside it is static ground, its one collider
// placed by its own node.
#[test]
fn a_skinned_model_collides_by_its_ragdoll_alone_beside_a_floor_that_stands() {
    let mut body = humanoid(Rig::Mannequin);
    let ground = floor(&mut body);
    let (tables, physics) = compiled_physics(&body);
    let expected = ragdoll_of(&humanoid(Rig::Mannequin), &RagdollSettings::default());
    assert!(
        same(&tables["ragdoll"], &expected),
        "the ragdoll fitted to the skin"
    );
    let instances = physics["instances"].as_array().expect("instances");
    let placed: Vec<&Value> = instances.iter().map(|i| &i["node"]).collect();
    assert_eq!(
        placed,
        [&json!(ground)],
        "the floor alone is static ground: {physics}"
    );
    let colliders = physics["colliders"].as_array().expect("colliders");
    assert_eq!(
        colliders.len(),
        1,
        "the skinned primitive cooks none: {physics}"
    );
    assert_eq!(instances[0]["collider"], json!(0));
    assert_eq!(physics["report"]["refused"], json!([]));
}
