//! The node list of a job's source (`--list-nodes`): the scene the compile publishes — the source
//! converted by its driver, loaded with its instances, splines and assemblies laid out, opened as
//! the compile opens it (`open`) —, its nodes as the job's rules read them, without compiling
//! anything. A rule's `match.index` (`name_match.rs`) names a node by its rank in this list; a host
//! lists a source that is not glTF — FBX, USD, OBJ, `.blend` — to show its objects and set theirs.
use super::progress::with_ratio;
use super::scene::open;
use crate::compiler::args::name_match::name_of;
use crate::compiler::source::nodes::{check_acyclic, node_parents, scene_roots};
use crate::support::json::as_usize;
use crate::*;

/// The job's rules a node is listed under: its object settings and its HLOD.
type Rules<'o> = (&'o ObjectSettings, &'o Hlod);

/// The node tree of `g`: each node as `listed` writes it, and the roots of the scene it renders
/// (`scene_roots`). `Err` as the compile refuses a hierarchy that names a node the document lacks
/// or closes on itself.
fn node_tree(g: &Value, rules: Rules<'_>) -> Result<Value> {
    let nodes = g["nodes"].as_array().map_or(&[][..], Vec::as_slice);
    check_acyclic(g)?;
    let parents = node_parents(nodes)?;
    let listed: Vec<Value> = (nodes.iter().zip(parents).enumerate())
        .map(|(at, (node, parent))| listed(g, (at, node, parent), rules))
        .collect();
    let roots = scene_roots(g, nodes)?;
    Ok(json!({"status": "ready", "nodes": listed, "roots": roots}))
}

/// Node `node` of `g`, at rank `at` under `parent`, as the list writes it: its rank, its name if it
/// has one, its parent's rank, whether it draws a mesh, that mesh's name, the name of each of its
/// primitives' materials in order — `null` for one unnamed or none —, the node's `extras` as
/// written, and its `settings` (`settings`). A node whose settings do not read, which the compile
/// refuses once it reads them, has none and the refusal's `code` and `message` instead.
fn listed(
    g: &Value,
    (at, node, parent): (usize, &Value, Option<usize>),
    rules: Rules<'_>,
) -> Value {
    // A rank read as the machine's width, never cut to it: 2³² names no mesh in the browser's
    // 32-bit module either.
    let mesh = as_usize(&node["mesh"]).and_then(|mesh| g["meshes"].get(mesh));
    let primitives = mesh.and_then(|mesh| mesh["primitives"].as_array());
    let materials: Vec<Option<&str>> = (primitives.into_iter().flatten())
        .map(|primitive| as_usize(&primitive["material"]))
        .map(|material| material.and_then(|m| name_of(g["materials"].get(m))))
        .collect();
    let mut entry = json!({
        "index": at,
        "name": node["name"].as_str(),
        "parent": parent,
        "mesh": node["mesh"].is_u64(),
        "meshName": name_of(mesh),
        "materials": materials,
        "extras": node.get("extras"),
    });
    match settings(g, at, rules) {
        Ok(settings) => entry["settings"] = settings,
        Err(refusal) => {
            entry["settings"] = Value::Null;
            entry["refusal"] = json!({"code": refusal.code, "message": refusal.message});
        }
    }
    entry
}

/// Node `at` of `g`'s settings as the compile resolves them: its object settings, each key of
/// `OBJECT_SETTINGS` (`ObjectSettings::node`), and under `HLOD_MARK` the HLOD layer its object
/// enters (`Hlod::assignment`), `null` for none. `Err` as either refuses.
fn settings(g: &Value, at: usize, (objects, hlod): Rules<'_>) -> Result<Value> {
    let mut settings = objects.node(g, at)?.entry();
    let layer = hlod.assignment(g, at, objects)?.layer;
    settings[HLOD_MARK] = json!(layer.map(|layer| &hlod.layers[layer].name));
    Ok(settings)
}

/// The node list of the source of `o` (`node_tree`), its conversion told to `progress` as a
/// compile tells it; `Err` as the compile's opening refuses the source. The grooms a node carries
/// stay in the scene: taking them out (`hair_strands::take`) moves no node.
pub fn list_nodes(o: &Options, progress: impl Fn(Value) + Sync) -> Result<Value> {
    let opened = open(o, &with_ratio(progress, false))?;
    let rules = (opened.o.object_settings()?, opened.o.hlod()?);
    node_tree(&opened.loaded.g, rules)
}

#[cfg(test)]
mod tests;
