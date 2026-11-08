//! World driver: a scene of placed models, each an actor, becomes one glTF intermediate scene,
//! which the compiler cuts into cells and builds the HLOD of as it does any model's.
//!
//! A world file (`.t3dworld`, JSON) lists actors: an id, the model file it places, relative to
//! the world's directory, its transform, and its object settings under the engine's names (the
//! HLOD layer under `hlod`, then `hlodInclude`, `spatiallyLoaded`… as `objectSettings` names
//! them). Each model is read by its own driver once, whatever the number of actors placing it
//! (`pour`), then its whole hierarchy is copied under a node named by the actor's id. Every node
//! an actor pours carries the actor's id in its `extras` (`ACTOR_EXTRA`) and its settings, so an
//! option's rule names an actor by `{"extras": {"actor": id}}`, and a node of a placed model by
//! that and its name: two models that each hold a `Chair` never mix.
//!
//! What it refuses, naming the actor: a world file that does not read, an id empty or given
//! twice, a model path that leaves the world's directory or names no file, a transform that is
//! not finite, a setting the engine does not name, a model no driver reads, and a model that
//! skins, animates or instances its nodes (it stays an object of its own, outside the world). What it counts without
//! yielding: a model's cameras and lights.
use super::*;
use crate::plugins::scene::convert::SceneTables;
use crate::plugins::scene::pour::{array, index, pour, Poured, Unpoured};
use crate::{hash_file, CompilerError};
use std::{collections::HashMap, fs, time::Instant};

mod read;

use read::{read_world, Actor};

pub(super) static WORLD: World = World;
pub(super) struct World;
/// Format name, as it travels in the manifest and in the cache key.
const NAME: &str = "world";
/// The file extension of a world.
const EXTENSION: &str = "t3dworld";
/// The `extras` key every node an actor pours carries its id under.
pub(crate) const ACTOR_EXTRA: &str = "actor";

impl Plugin for World {
    fn name(&self) -> &'static str {
        NAME
    }
    fn version(&self) -> &'static str {
        "world-1"
    }
    fn extensions(&self) -> &'static [&'static str] {
        &[EXTENSION]
    }
}

impl ScenePlugin for World {
    fn accepts_head(&self, _head: &[u8]) -> bool {
        false
    }
    fn convert(&self, request: &SceneRequest<'_>) -> Result<PathBuf> {
        convert(request, self)
    }
    /// A directory whose top holds a world is the world's: the models under it are its inputs,
    /// never competing sources.
    fn project_inputs(&self, directory: &Path) -> Option<Vec<PathBuf>> {
        let worlds: Vec<PathBuf> = (fs::read_dir(directory).ok()?.flatten())
            .map(|entry| entry.path())
            .filter(|path| path.is_file() && path.extension().is_some_and(|e| e == EXTENSION))
            .collect();
        Some(worlds).filter(|worlds| !worlds.is_empty())
    }
}

/// The refusal of `actor`'s, its message naming it first.
pub(crate) fn refused(
    code: &'static str,
    actor: &str,
    why: impl std::fmt::Display,
) -> CompilerError {
    CompilerError::new(code, format!("world actor \"{actor}\": {why}"))
}

/// Reads the world and writes its conversion into the cache. Nothing is written beside it.
fn convert(request: &SceneRequest<'_>, plugin: &dyn ScenePlugin) -> Result<PathBuf> {
    let started = Instant::now();
    let worlds: Vec<_> = (request.inputs.iter())
        .filter(|input| input.extension().is_some_and(|kind| kind == EXTENSION))
        .collect();
    let file = *single_input(&worlds, NAME, ".t3dworld world")?;
    let root = crate::compiler::source::safe_path::parent_or_dot(file).to_path_buf();
    let bytes = fs::read(file)?;
    let actors = read_world(&bytes, &root)?;
    let source_dir = image_root(request.source);
    let mut scene = SceneTables::new(plugin);
    scene.read_source(file, bytes.len(), &hash_file(file)?);
    let mut models: HashMap<PathBuf, Poured> = HashMap::new();
    for actor in &actors {
        cancel::check(request.cancelled)?;
        if !models.contains_key(&actor.model) {
            let poured = pour(&actor.model, request, &mut scene, &source_dir, NAME)
                .map_err(|unpoured| unpoured_refusal(actor, unpoured))?;
            animated(actor, &poured.gltf)?;
            models.insert(actor.model.clone(), poured);
        }
        place(actor, &models[&actor.model], &mut scene)?;
        scene.count("actors", 1);
    }
    super::finish(
        scene,
        request,
        plugin,
        file,
        started,
        "world: no actor of this world draws a mesh",
    )
}

/// The refusal of a model the actor places that did not pour.
fn unpoured_refusal(actor: &Actor, Unpoured { code, note }: Unpoured) -> CompilerError {
    let model = actor.model.display();
    let why = note.unwrap_or_else(|| format!("{model}: {code}"));
    refused(
        "IMPORT_ERROR",
        &actor.id,
        format!("its model is not read ({why})"),
    )
}

/// A model that skins, animates or instances its nodes is refused: its bones, clips or copies
/// would be lost in the world, so it stays an object of its own.
fn animated(actor: &Actor, gltf: &Value) -> Result<()> {
    let instances = array(gltf, "nodes").iter().any(|node| {
        node.pointer("/extensions/EXT_mesh_gpu_instancing")
            .is_some()
    });
    let what = if !array(gltf, "skins").is_empty() {
        "skins"
    } else if !array(gltf, "animations").is_empty() {
        "animates"
    } else if instances {
        "instances its nodes (EXT_mesh_gpu_instancing)"
    } else {
        return Ok(());
    };
    let why =
        format!("its model {what}; such a model stays an object of its own, outside the world");
    Err(refused("WORLD_ACTOR_UNSUPPORTED", &actor.id, why))
}

/// Copies the model's hierarchy, the nodes its scene reaches, under a node named by the actor's
/// id, each node its own transform and mesh, its `extras` holding the actor's id and settings over
/// its own.
fn place(actor: &Actor, poured: &Poured, scene: &mut SceneTables) -> Result<()> {
    let nodes = array(&poured.gltf, "nodes");
    let invalid = || {
        refused(
            "IMPORT_ERROR",
            &actor.id,
            "its model's hierarchy does not compose",
        )
    };
    crate::compiler::source::node_transform::world_matrices(&poured.gltf).map_err(|_| invalid())?;
    let model_roots = model_roots(&poured.gltf, nodes.len()).map_err(|_| invalid())?;
    let ranks = reached(nodes, &model_roots, scene.nodes.len());
    for (rank, node) in nodes.iter().enumerate() {
        if ranks[rank].is_none() {
            continue;
        }
        let mut copy = serde_json::Map::new();
        for key in [
            "name",
            "matrix",
            "translation",
            "rotation",
            "scale",
            "weights",
        ] {
            if let Some(value) = node.get(key) {
                copy.insert(key.into(), value.clone());
            }
        }
        if let Some(mesh) = index(&node["mesh"], &poured.meshes) {
            copy.insert("mesh".into(), json!(mesh));
        }
        let children: Vec<usize> = (node["children"].as_array().into_iter().flatten())
            .filter_map(|child| ranks.get(child.as_u64()? as usize).copied().flatten())
            .collect();
        if !children.is_empty() {
            copy.insert("children".into(), json!(children));
        }
        if node.get("camera").is_some() {
            scene.report.add("world-model-camera");
        }
        if node.pointer("/extensions/KHR_lights_punctual").is_some() {
            scene.report.add("world-model-light");
        }
        copy.insert("extras".into(), actor.extras(node.get("extras")));
        scene.node(Value::Object(copy));
    }
    let mut roots: Vec<usize> = model_roots.iter().filter_map(|root| ranks[*root]).collect();
    if poured.unit != 1.0 {
        let unit = poured.unit;
        let scaled =
            json!({"scale":[unit, unit, unit],"children":roots,"extras":actor.extras(None)});
        roots = vec![scene.node(scaled)];
    }
    let mut node = actor.transform.clone();
    node.insert("name".into(), json!(actor.id));
    node.insert("children".into(), json!(roots));
    node.insert("extras".into(), actor.extras(None));
    scene.node(Value::Object(node));
    Ok(())
}

/// The scene rank each model node takes, from `base` in the model's order, none for a node its
/// roots do not reach: it would stand at the world's root, untransformed.
fn reached(nodes: &[Value], roots: &[usize], base: usize) -> Vec<Option<usize>> {
    let mut seen = vec![false; nodes.len()];
    let mut stack = roots.to_vec();
    while let Some(rank) = stack.pop() {
        if std::mem::replace(&mut seen[rank], true) {
            continue;
        }
        let children = nodes[rank]["children"].as_array().into_iter().flatten();
        stack.extend(
            children
                .filter_map(|c| c.as_u64().map(|c| c as usize))
                .filter(|c| *c < nodes.len()),
        );
    }
    let mut next = base;
    seen.iter()
        .map(|kept| {
            kept.then(|| {
                next += 1;
                next - 1
            })
        })
        .collect()
}

/// The model's roots: those of its scene, else every node no other cites as child.
fn model_roots(gltf: &Value, count: usize) -> Result<Vec<usize>> {
    let scene = gltf["scene"].as_u64().unwrap_or(0) as usize;
    match gltf["scenes"][scene]["nodes"].as_array() {
        Some(roots) => Ok(roots
            .iter()
            .filter_map(|root| root.as_u64().map(|r| r as usize))
            .filter(|root| *root < count)
            .collect()),
        None => crate::compiler::source::nodes::hierarchy_roots(array(gltf, "nodes")),
    }
}
