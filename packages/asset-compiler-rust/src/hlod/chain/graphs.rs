//! What the world stage tells of the material graphs its HLOD reads (`stage_world_roots`), told,
//! never an error, once per material and world actor wearing it — once per material where no
//! world actor poured its objects —, its message naming the actor first (`world actor "<id>": …`)
//! and the nodes, for the objects whose layers bake their materials alone:
//! - `graph-node-frozen`: the compile of the graph its surface is drawn by reads nodes at a fixed
//!   value — the time at zero, the camera at the world's origin looking along the surface's
//!   normal, the pixel normal the vertex normal, the object at the world's origin —, as Unreal
//!   bakes a material (`ExportMaterialProxy.h`, `MaterialRenderItem.cpp`): the HLOD shows them
//!   still;
//! - `graph-material-refused`: the job's host refused the graph (a node that does not compile, a
//!   texture naming no image), or its code does not compile on the job's device — as the bakes
//!   this run made found it (`Library::graphs_told`), with the device's reason, none where every
//!   cell was read from the compile cache —: the HLOD bakes the material as its glTF material holds
//!   it.
//!
//! What it tells is read from the job's translation and from those bakes: it asks nothing of the
//! device. The materials whose code the device refused are named in the stage's report
//! (`GRAPHS_LEFT_OUT`): the product is this device's, not the job's, and the compile cache never
//! reuses it (`compiler/cache/reuse_proof.rs`), so a run on a device compiling them bakes them, as
//! Unreal saves a material's shader map to its derived data cache only once it compiled
//! (`ShaderCompiler.cpp`).
use super::Instance;
use crate::compiler::args::graphs::GraphBake;
use crate::compiler::args::name_match::name_of;
use crate::compiler::materials::AlphaMode;
use crate::hlod::options::Assigned;
use crate::*;

/// A graph whose bake reads nodes at a fixed value.
const FROZEN: &str = "graph-node-frozen";
/// A graph left out of the bakes.
const REFUSED: &str = "graph-material-refused";
/// The field of the stage's report naming the materials, by name, whose graph the job's device left
/// out of the bakes of objects a layer bakes: a folder whose manifest names one is never reused.
pub(crate) const GRAPHS_LEFT_OUT: &str = "graphsLeftOut";

/// What `graph`, the material `name`'s — `material` its glTF document —, tells of itself, its code
/// left out of the bakes where `left_out` gives the device's reason: its code and its message's
/// end, none where it bakes whole.
fn told(
    graph: &GraphBake,
    (name, material, left_out): (&str, &Value, Option<&str>),
) -> Option<(&'static str, String)> {
    let refused = |at: String, why: &str| {
        let message = format!(
            "material \"{name}\":{at} {why}; its HLOD bakes it as its glTF material holds it"
        );
        Some((REFUSED, message))
    };
    if let GraphBake::Refused { node, message } = graph {
        let at = node.map_or(String::new(), |n| format!(" node {n}:"));
        return refused(at, message);
    }
    if let Some(reason) = left_out {
        let why = format!("its code does not compile for the bake: {reason}");
        return refused(String::new(), &why);
    }
    let blends = AlphaMode::of(material) == AlphaMode::Blend;
    let frozen = (graph.variant(blends)).map_or(&[][..], |v| v.frozen.as_slice());
    if frozen.is_empty() {
        return None;
    }
    let nodes: Vec<String> = (frozen.iter())
        .map(|f| format!("node {} ({})", f.node, f.kind))
        .collect();
    let message = format!(
        "material \"{name}\": its HLOD bakes {} at a fixed value",
        nodes.join(", ")
    );
    Some((FROZEN, message))
}

/// The warnings of the graphs the HLOD's `instances` wear, the materials of `g` — those whose graph
/// the bakes left out in `left_out`, with the device's reason —, the objects published as `nodes`
/// — each object's layer as `assignments` holds it —, written in the stage's `report` as
/// `graphWarnings` where there are some: one per material and world actor wearing it on an object
/// a layer of whose chain in `hlod` bakes its materials, in the order of the materials' ranks then
/// of the actors' ids; and the names of those materials left out, as `GRAPHS_LEFT_OUT`.
pub(super) fn tell(
    report: &mut Value,
    (o, hlod): (&Options, &crate::Hlod),
    (g, nodes, assignments): (&Value, &[Value], &[Assigned]),
    (instances, left_out): (&[Instance], &BTreeMap<u64, String>),
) -> Result<()> {
    let baked = |node: usize| {
        let layer = assignments.get(node).and_then(|a| a.layer);
        (layer.into_iter().chain(hlod.ancestors(layer)))
            .any(|l| crate::hlod::flatten::bakes(&hlod.layers[l]))
    };
    let options = o.materials()?;
    let mut wearers: BTreeMap<u64, BTreeSet<Option<&str>>> = BTreeMap::new();
    for instance in instances.iter().filter(|i| baked(i.node)) {
        let Some(material) = instance.material else {
            continue;
        };
        let actor = nodes
            .get(instance.node)
            .and_then(|n| n["extras"][ACTOR_EXTRA].as_str());
        wearers.entry(material).or_default().insert(actor);
    }
    let (mut out, mut dropped) = (Vec::new(), Vec::new());
    for (material, actors) in wearers {
        let Some(document) = g.pointer(&format!("/materials/{material}")) else {
            continue;
        };
        let Some((name, graph)) =
            name_of(Some(document)).and_then(|n| Some((n, options.graph(n)?)))
        else {
            continue;
        };
        let reason = left_out.get(&material).map(String::as_str);
        if reason.is_some() {
            dropped.push(name);
        }
        let Some((code, message)) = told(graph, (name, document, reason)) else {
            continue;
        };
        for actor in actors {
            let whose = actor.map_or(String::new(), |id| format!("world actor \"{id}\": "));
            out.push(json!({"code": code, "material": name, "actor": actor,
                "message": format!("{whose}{message}")}));
        }
    }
    if !out.is_empty() {
        report["graphWarnings"] = json!(out);
    }
    if !dropped.is_empty() {
        report[GRAPHS_LEFT_OUT] = json!(dropped);
    }
    Ok(())
}

#[cfg(test)]
mod tests;
