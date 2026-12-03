//! `EXT_mesh_gpu_instancing`: a node that draws its mesh once per instance, each instance placed
//! by the translation, rotation and scale its accessors hold, applied before the node's own
//! transform. The load expands every instance into a child node that carries the mesh and that
//! pose, so the stages after it — selection, tables, physics, lights — place it by the one
//! world walk (`node_transform.rs`, `world_matrices`) and none of them reads the extension.
use crate::compiler::source::nodes::{append_children, child_name};
use crate::support::json::picked;
use crate::*;

pub(crate) const EXTENSION: &str = "EXT_mesh_gpu_instancing";
/// The instance attributes, the node field each one fills, and its width.
const POSES: [(&str, &str, usize); 3] = [
    ("TRANSLATION", "translation", 3),
    ("ROTATION", "rotation", 4),
    ("SCALE", "scale", 3),
];
/// What an instance takes from its node: the mesh and what binds to that mesh.
const CARRIED: [&str; 3] = ["mesh", "skin", "weights"];
/// The keys of a node's `extras` beside its object settings that say what its object is: its HLOD
/// mark, its world actor and the actor's layer.
const OBJECT_EXTRAS: [&str; 3] = [HLOD_MARK, ACTOR_EXTRA, ACTOR_LAYER_EXTRA];

/// One child node per instance, carrying the node's mesh, skin and morph weights, and what its
/// `extras` say of the object it drew (`OBJECT_EXTRAS`): each instance is that object, its HLOD
/// mark, its object settings and its world actor its own. The node's other `extras` stay on it.
fn instances(g: &Value, bin: &[u8], node: &Value, attributes: &Value) -> Result<Vec<Value>> {
    let mut template = picked(node.as_object(), &CARRIED);
    let extras = node["extras"].as_object();
    let mut object = picked(extras, &OBJECT_EXTRAS);
    object.extend(picked(extras, &OBJECT_SETTINGS));
    if !object.is_empty() {
        template.insert("extras".into(), Value::Object(object));
    }
    let mut out: Option<Vec<Value>> = None;
    for (attribute, field, width) in POSES {
        let Some(index) = attributes.get(attribute) else {
            continue;
        };
        let values = accessor(g, bin, required_index(Some(index), attribute)?, None)?;
        if values.width != width {
            return Err(invalid(format!(
                "{EXTENSION} {attribute} has the wrong type"
            )));
        }
        // Decoded first: `collect_f32` bounds the count by what memory can hold, so a sparse
        // accessor that declares billions of instances is refused, never allocated blindly.
        let poses = values.collect_f32()?;
        let out = match &mut out {
            Some(out) => out,
            None => {
                let mut children = reserve(values.count)?;
                children.resize(values.count, Value::Object(template.clone()));
                out.insert(children)
            }
        };
        if out.len() != values.count {
            return Err(invalid(format!("{EXTENSION} attributes differ in count")));
        }
        for (child, pose) in out.iter_mut().zip(poses.chunks_exact(width)) {
            child[field] = json!(pose);
        }
    }
    let mut out = out.ok_or_else(|| invalid(format!("{EXTENSION} names no attribute")))?;
    if let Some(name) = node.get("name").and_then(Value::as_str) {
        for (at, child) in out.iter_mut().enumerate() {
            child["name"] = json!(child_name(name, at));
        }
    }
    Ok(out)
}

/// Replaces each instanced mesh of `g` by child nodes, one per instance, appended after every
/// existing node so no index the document already holds moves. The instanced node keeps its own
/// transform, children, light, camera and `extras`; its mesh leaves it for its instances, and its
/// HLOD mark with it: a group draws nothing a layer could take.
pub(crate) fn expand_gpu_instances(g: &mut Value, bin: &[u8]) -> Result<()> {
    let Some(nodes) = g.get("nodes").and_then(Value::as_array) else {
        return Ok(());
    };
    let mut expanded = Vec::new();
    for (id, node) in nodes.iter().enumerate() {
        let attributes = node
            .get("extensions")
            .and_then(|e| e.get(EXTENSION)?.get("attributes"));
        if let (Some(attributes), Some(_)) = (attributes, node.get("mesh")) {
            expanded.push((id, instances(g, bin, node, attributes)?));
        }
    }
    if expanded.is_empty() {
        return Ok(());
    }
    // Checked before the table grows: an index one past the last node stays refused instead of
    // landing on an instance.
    crate::compiler::source::nodes::check_references(g, nodes)?;
    let nodes = g["nodes"].as_array_mut().expect("nodes checked above");
    let mut moved = Vec::with_capacity(expanded.len());
    for (id, children) in expanded {
        let first = nodes.len();
        let node = nodes[id]
            .as_object_mut()
            .expect("an instanced node is an object");
        for field in CARRIED {
            node.remove(field);
        }
        if let Some(extras) = node.get_mut("extras").and_then(Value::as_object_mut) {
            extras.remove(crate::HLOD_MARK);
        }
        if let Some(extensions) = node.get_mut("extensions").and_then(Value::as_object_mut) {
            extensions.remove(EXTENSION);
        }
        let range = first..first + children.len();
        append_children(&mut nodes[id], range.clone())?;
        nodes.extend(children);
        moved.push((id, range));
    }
    retarget_weight_channels(g, &moved);
    for list in ["extensionsUsed", "extensionsRequired"] {
        if let Some(names) = g.get_mut(list).and_then(Value::as_array_mut) {
            names.retain(|name| name != EXTENSION);
        }
    }
    Ok(())
}

/// A morph animation that drove the instanced node's `weights` drives each instance instead: the
/// weights left the node with its mesh, and a channel still aimed at it would move nothing.
fn retarget_weight_channels(g: &mut Value, moved: &[(usize, std::ops::Range<usize>)]) {
    let Some(animations) = g.get_mut("animations").and_then(Value::as_array_mut) else {
        return;
    };
    for animation in animations {
        let Some(channels) = animation.get_mut("channels").and_then(Value::as_array_mut) else {
            continue;
        };
        let mut added = Vec::new();
        channels.retain(|channel| {
            if channel.pointer("/target/path").and_then(Value::as_str) != Some("weights") {
                return true;
            }
            let target = channel.pointer("/target/node").and_then(Value::as_u64);
            let Some((_, children)) = moved.iter().find(|(id, _)| target == Some(*id as u64))
            else {
                return true;
            };
            for child in children.clone() {
                let mut copy = channel.clone();
                copy["target"]["node"] = json!(child);
                added.push(copy);
            }
            false
        });
        channels.extend(added);
    }
}
