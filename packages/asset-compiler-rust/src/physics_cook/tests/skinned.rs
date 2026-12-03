//! A node drawing its mesh through a skin is no static ground (`skinned.rs`): a skinned model's
//! collision is its ragdoll. A mesh only such nodes draw cooks no collider; one another node draws
//! as it stands keeps its collider, placed by that node alone.
use super::cook_scene;
use crate::physics_cook::skinned_meshes;
use serde_json::{json, Value};
use std::collections::{BTreeMap, BTreeSet};

/// A figure bending mesh 0 through a skin, a statue drawing mesh 0 as it stands, a body bending
/// mesh 1 and a floor drawing mesh 2, then the bone both skins name.
fn scene() -> Value {
    json!({
        "meshes":[{"primitives":[]},{"primitives":[]},{"primitives":[]}],
        "skins":[{"joints":[4]}],
        "nodes":[{"name":"figure","mesh":0,"skin":0},
            {"name":"statue","mesh":0,"translation":[2, 0, 0]},
            {"name":"body","mesh":1,"skin":0},{"name":"floor","mesh":2},{"name":"bone"}],
    })
}

// Behaviour: of the four drawn nodes, mesh 1 alone is drawn through a skin alone and cooks no
// collider; mesh 0 keeps its collider for the statue that draws it as it stands; with the statue
// left out, mesh 0 is drawn through a skin alone too.
#[test]
fn a_mesh_only_skinned_nodes_draw_cooks_no_collider() {
    let g = scene();
    assert_eq!(
        skinned_meshes(&g, &BTreeSet::from([0, 1, 2, 3])),
        BTreeSet::from([1])
    );
    assert_eq!(
        skinned_meshes(&g, &BTreeSet::from([0, 2, 3])),
        BTreeSet::from([0, 1])
    );
    assert_eq!(skinned_meshes(&g, &BTreeSet::from([3])), BTreeSet::new());
}

// Behaviour: every collider handed in is kept, but only the nodes drawing as they stand place one:
// the statue places mesh 0's beside the floor's; the figure and the body, drawn through a skin,
// place none, even with a collider cooked for their meshes.
#[test]
fn a_node_drawing_through_a_skin_places_no_static_collider() {
    let (shown, mesh_map) = (
        BTreeSet::from([0, 1, 2, 3]),
        BTreeMap::from([(0, 0), (1, 1), (2, 2)]),
    );
    let primitives: Vec<Value> = (0..3)
        .map(|mesh| json!({"mesh":mesh,"primitive":0}))
        .collect();
    let collision = json!({"kind":"mesh","tiles":[],"triangles":2});
    let collisions = [collision.clone(), collision.clone(), collision];
    let g = scene();
    let (root, _, written) = cook_scene(
        "skinned-cook",
        (&g, &[]),
        (&shown, &mesh_map),
        &primitives,
        &collisions,
    );
    let placed: Vec<(&Value, &Value)> = (written["instances"].as_array().unwrap().iter())
        .map(|i| (&i["node"], &i["collider"]))
        .collect();
    assert_eq!(
        placed,
        [(&json!(1), &json!(0)), (&json!(3), &json!(2))],
        "the statue and the floor alone"
    );
    assert_eq!(written["report"]["colliders"], json!(3));
    std::fs::remove_dir_all(root).unwrap();
}
