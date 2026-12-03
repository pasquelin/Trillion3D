//! Nested and instanced glTF nodes, and a child light, cook at their world placement.
//!
//! The committed `tests/fixtures/formats/gltf-world/` (its README says what it holds) nests a mesh
//! and a point light under a moved, turned and scaled parent, and draws a second mesh twice through
//! `EXT_mesh_gpu_instancing`. The expected positions are written here by hand from the file's
//! numbers, never computed by the compiler's own walk.
use super::*;
use crate::compiler::source::node_transform::world_matrices;
use trillion3d_math::matrix::transform_point;

type Triangle = [[f64; 3]; 3];

/// The fixture triangle's corners, as `world.bin` stores them.
const CORNERS: Triangle = [[0.0, 0.0, 0.0], [1.0, 0.0, 0.0], [0.0, 1.0, 0.0]];

/// The triangles the file places in the world: `house` maps `(x,y,z)` to `(10+2z, 2y, -2x)`.
const EXPECTED: [Triangle; 3] = [
    // `wall`: the triangle moved by (1,0,0).
    [[10.0, 0.0, -2.0], [10.0, 0.0, -4.0], [10.0, 2.0, -2.0]],
    // `wing`'s first instance: moved by (1,0,0), then by the node's (0,0,3).
    [[16.0, 0.0, -2.0], [16.0, 0.0, -4.0], [16.0, 2.0, -2.0]],
    // Its second: scaled by 3, a quarter turn about Z, moved by (0,2,0), then by (0,0,3).
    [[16.0, 4.0, 0.0], [16.0, 10.0, 0.0], [16.0, 4.0, 6.0]],
];

/// `lamp`: (0,1,0) under `wall`, so (1,1,0) in `house`'s frame.
const LAMP: [f64; 3] = [10.0, 2.0, -2.0];

fn close(a: &[f64], b: &[f64]) -> bool {
    a.len() == b.len() && a.iter().zip(b).all(|(x, y)| (x - y).abs() < 1e-5)
}

/// The committed fixture: its document and its binary.
fn committed() -> (Value, Vec<u8>) {
    let folder = golden_dir("gltf-world");
    let bin = fs::read(folder.join("world.bin")).expect("bin");
    (read_json(&folder.join("world.gltf")), bin)
}

#[test]
fn nested_and_instanced_nodes_cook_at_their_world_placement() {
    let (document, bin) = committed();
    let (_root, options) = gltf_fixture("world", &document, &bin);
    let result = compile(&options, |_| {}).expect("compile");
    let directory = options.key_directory(result["key"].as_str().expect("key"));

    // Meshes: the node table the runtime reads, composed into world matrices.
    // The table writes an absent field as `null`, which a glTF node leaves out.
    let tables = read_json(&directory.join("scene-tables.json"));
    let mut nodes: Vec<Value> = tables["nodes"]
        .as_array()
        .expect("nodes")
        .iter()
        .map(|node| {
            let mut node = node.as_object().expect("node").clone();
            node.retain(|_, value| !value.is_null());
            Value::Object(node)
        })
        .collect();
    // The placed meshes, each in a cell under its core parent: joined to the graph as its children.
    for mut placed in crate::tests::scene::partition::cell_nodes(&directory) {
        let parent = placed["parent"].as_u64();
        let node = placed.as_object_mut().expect("node");
        node.remove("parent");
        node.retain(|_, value| !value.is_null());
        if let Some(parent) = parent {
            let rank = nodes.len();
            let children = nodes[parent as usize]
                .as_object_mut()
                .expect("parent")
                .entry("children")
                .or_insert(json!([]));
            children.as_array_mut().expect("children").push(json!(rank));
        }
        nodes.push(placed);
    }
    let worlds = world_matrices(&json!({ "nodes": nodes })).expect("world");
    let mut drawn: Vec<Triangle> = (0..nodes.len())
        .filter(|id| nodes[*id].get("mesh").is_some())
        .map(|id| CORNERS.map(|corner| transform_point(&worlds[id], corner)))
        .collect();
    drawn.sort_by(|a, b| a[0].partial_cmp(&b[0]).expect("finite"));
    assert_eq!(
        drawn.len(),
        EXPECTED.len(),
        "one mesh node per instance: {drawn:?}"
    );
    for (cooked, expected) in drawn.iter().zip(&EXPECTED) {
        let cooked = cooked.as_flattened();
        assert!(
            close(cooked, expected.as_flattened()),
            "{cooked:?} != {expected:?}"
        );
    }

    // The light: `lights.json`, in world space.
    let lights = read_json(&directory.join("lights.json"));
    let position: Vec<f64> = lights["lights"][0]["position"]
        .as_array()
        .expect("position")
        .iter()
        .filter_map(Value::as_f64)
        .collect();
    assert!(close(&position, &LAMP), "lamp at {position:?}");
}

#[test]
fn instance_attributes_of_different_counts_are_refused() {
    let (mut document, bin) = committed();
    // One scale for two translations: the instances cannot be told apart.
    document["accessors"][4]["count"] = json!(1);
    let (_root, options) = gltf_fixture("world", &document, &bin);
    let error = compile(&options, |_| {}).expect_err("mismatched instance counts");
    assert_eq!(error.code, "INVALID_GLTF", "{error:?}");
}

#[test]
fn a_scene_root_past_the_node_table_stays_refused() {
    let (mut document, bin) = committed();
    // Node 4 does not exist in the file: it must not become `wing`'s first instance.
    document["scenes"][0]["nodes"] = json!([0, 4]);
    let (_root, options) = gltf_fixture("world", &document, &bin);
    let error = compile(&options, |_| {}).expect_err("scene root out of bounds");
    assert_eq!(error.code, "INVALID_GLTF", "{error:?}");
}

#[test]
fn a_morph_channel_on_an_instanced_node_drives_each_instance() {
    let (mut document, bin) = committed();
    document["animations"] = json!([{
        "samplers": [{"input": 0, "output": 0}],
        "channels": [{"sampler": 0, "target": {"node": 2, "path": "weights"}}],
    }]);
    crate::compiler::source::instancing::expand_gpu_instances(&mut document, &bin).expect("expand");
    // `wing` (node 2) gave its mesh to nodes 4 and 5, its two instances.
    let targets: Vec<&Value> = document["animations"][0]["channels"]
        .as_array()
        .expect("channels")
        .iter()
        .map(|channel| &channel["target"]["node"])
        .collect();
    assert_eq!(targets, [&json!(4), &json!(5)]);
}

// Behaviour: each instance is the object its node drew: it carries what the node's `extras` say of
// it — its HLOD mark, object settings, world actor and layer —, and the node, a group now, keeps
// its `extras` but the mark.
#[test]
fn an_instance_carries_its_nodes_extras() {
    let (mut document, bin) = committed();
    let object =
        json!({"hlod": "near", "actor": "a", "actorLayer": "far", "spatiallyLoaded": false});
    let mut extras = object.clone();
    extras["blenderProperty"] = json!(7);
    document["nodes"][2]["extras"] = extras.clone();
    crate::compiler::source::instancing::expand_gpu_instances(&mut document, &bin).expect("expand");
    for instance in [4, 5] {
        let carried = &document["nodes"][instance]["extras"];
        assert_eq!(carried, &object, "instance {instance}");
    }
    let mut kept = extras;
    kept.as_object_mut().expect("extras").remove("hlod");
    assert_eq!(
        document["nodes"][2]["extras"], kept,
        "the group keeps the rest"
    );
}
