//! A poured model as a world's actors place it: the nodes its scene reaches, its roots, those that
//! draw still, and what refuses it, naming the actor.
use super::*;
use crate::compiler::args::objects::ObjectSettings;
use crate::compiler::source::nodes;
use crate::compiler::tables::partition::boxes::{morphing, moves, simulated};

/// A model as actors place it: poured once, then the nodes its scene reaches in its order, the
/// position of each among them (dense: only reached nodes are read), its roots, and the nodes that
/// draw still (a mark there is taken; on a hidden or moving one it would be told unplaced).
pub(super) struct Model {
    pub(super) poured: Poured,
    pub(super) kept: Vec<usize>,
    pub(super) at: Vec<usize>,
    pub(super) roots: Vec<usize>,
    pub(super) still: Vec<bool>,
}

/// The nodes of a poured model its scene reaches, its roots, and those that draw still, as the
/// partition reads them (`Placing::place`); refused, naming the actor, when its hierarchy does not
/// compose, a node's own setting does not read, or it holds what the world cannot place yet.
pub(super) fn walk(actor: &Actor, poured: Poured) -> Result<Model> {
    let invalid = |e: CompilerError| {
        let why = format!("its model's hierarchy does not compose ({})", e.message);
        refused("IMPORT_ERROR", &actor.id, why)
    };
    let gltf = &poured.gltf;
    let all = array(gltf, "nodes");
    nodes::check_acyclic(gltf).map_err(invalid)?;
    nodes::hierarchy_roots(all).map_err(invalid)?;
    let (reached, hidden) = nodes::scene_nodes(gltf).map_err(invalid)?;
    let kept: Vec<usize> = reached.into_iter().collect();
    unsupported(actor, gltf, &kept)?;
    own_settings(actor, all, &kept)?;
    let parents = nodes::node_parents(all).map_err(invalid)?;
    // A scene root under a reached node stands under it alone: listed twice, it would have two
    // parents in the world; one under a node the scene does not reach heads the actor's nodes.
    let mut roots: Vec<usize> = Vec::new();
    for root in nodes::scene_roots(gltf, all).map_err(invalid)? {
        let under = parents[root].is_some_and(|parent| kept.binary_search(&parent).is_ok());
        if !under && !roots.contains(&root) {
            roots.push(root);
        }
    }
    let mut at = vec![0; all.len()];
    for (position, rank) in kept.iter().enumerate() {
        at[*rank] = position;
    }
    let morphs = morphing(gltf);
    let still = (all.iter().enumerate())
        .map(|(rank, node)| !hidden.contains(&rank) && !moves(node, &morphs) && !simulated(node))
        .collect();
    Ok(Model {
        poured,
        kept,
        at,
        roots,
        still,
    })
}

/// A model node's own settings (its `extras`) read as the compile reads them: one that does not
/// read refuses the actor here, naming the node.
fn own_settings(actor: &Actor, nodes: &[Value], kept: &[usize]) -> Result<()> {
    for rank in kept {
        if let Some(extras) = nodes[*rank]["extras"].as_object() {
            let name = nodes[*rank]["name"]
                .as_str()
                .map_or(format!("{rank}"), str::to_string);
            ObjectSettings::check_own(extras, &format!("its model's node {name}: extras."))
                .map_err(|e| refused("IMPORT_ERROR", &actor.id, e.message))?;
        }
    }
    Ok(())
}

/// Counts what the world leaves out of a model's reached nodes: cameras, lights.
pub(super) fn count_left_out(model: &Model, scene: &mut SceneTables) {
    let nodes = array(&model.poured.gltf, "nodes");
    for node in model.kept.iter().map(|rank| &nodes[*rank]) {
        if node.get("camera").is_some() {
            scene.report.add("world-model-camera");
        }
        if node["extensions"].get(LIGHTS).is_some() {
            scene.report.add("world-model-light");
        }
    }
}

/// The node extensions a placed node keeps as they are: they name no table of the model.
pub(super) const KEPT_EXTENSIONS: [&str; 1] = ["KHR_node_visibility"];
/// The node extensions a placed node leaves out, counted: the cells never hold lights.
const LIGHTS: &str = "KHR_lights_punctual";

/// A model that skins, animates, or whose reached nodes carry an extension the world does not
/// place yet (instances, strands, bodies: they name tables of the model the pour does not shift)
/// is refused: its bones, clips, copies or strands would be lost, so it stays an object of its own.
fn unsupported(actor: &Actor, gltf: &Value, kept: &[usize]) -> Result<()> {
    let nodes = array(gltf, "nodes");
    let extension = kept.iter().find_map(|rank| {
        (nodes[*rank]["extensions"].as_object().into_iter().flatten())
            .map(|(name, _)| name.as_str())
            .find(|name| *name != LIGHTS && !KEPT_EXTENSIONS.contains(name))
    });
    let what = if !array(gltf, "skins").is_empty() {
        "skins".to_string()
    } else if !array(gltf, "animations").is_empty() {
        "animates".to_string()
    } else if let Some(extension) = extension {
        format!("carries {extension} on a node")
    } else {
        return Ok(());
    };
    let why =
        format!("its model {what}; such a model stays an object of its own, outside the world");
    Err(refused("WORLD_ACTOR_UNSUPPORTED", &actor.id, why))
}
