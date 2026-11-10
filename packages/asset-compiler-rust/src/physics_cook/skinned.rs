//! A skinned model's collision is its ragdoll (`compiler/tables/ragdoll.rs`), as an Unreal skeletal
//! mesh collides by its physics asset alone and cooks no static collision: its skin, a shape at
//! rest that its joints bend away from at once, is never static ground. A node drawing its mesh
//! through a skin is placed by no static instance (`stage.rs`), and a mesh only such nodes draw
//! cooks no collider at all (`skinned_meshes`, read by the compile of its primitives).
use serde_json::Value;
use std::collections::BTreeSet;

/// Whether `node` draws its mesh through a skin: its vertices follow its joints, not its node.
pub(crate) fn drawn_through_skin(node: &Value) -> bool {
    node.get("skin").is_some()
}

/// The source meshes of `g` that the nodes `chosen` draw through a skin alone: no chosen node draws
/// one as it stands, so none of its primitives cooks a collider. A mesh one node bends and another
/// draws still keeps its collider, for that other node.
pub(crate) fn skinned_meshes(g: &Value, chosen: &BTreeSet<usize>) -> BTreeSet<usize> {
    let nodes = g["nodes"].as_array().map_or(&[][..], Vec::as_slice);
    let (mut skinned, mut still) = (BTreeSet::new(), BTreeSet::new());
    for node in chosen.iter().filter_map(|&n| nodes.get(n)) {
        let Some(mesh) = node.get("mesh").and_then(crate::support::json::as_usize) else {
            continue;
        };
        match drawn_through_skin(node) {
            true => skinned.insert(mesh),
            false => still.insert(mesh),
        };
    }
    skinned.difference(&still).copied().collect()
}
