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
//! not finite, a setting the engine refuses, a model no driver reads or whose images lie outside
//! the world's directory, and a model that skins, animates or whose nodes carry an extension it
//! does not place yet (it stays an object of its own, outside the world). What it counts without
//! yielding: a model's cameras and lights.
use super::*;
use crate::plugins::scene::convert::SceneTables;
use crate::plugins::scene::pour::{array, pour, retarget, Poured, Rule, Unpoured};
use crate::CompilerError;
use std::{collections::HashMap, fs, time::Instant};

mod read;
mod walk;

use read::{read_world, Actor};
use walk::{count_left_out, walk, Model, KEPT_EXTENSIONS};

pub(super) static WORLD: World = World;
pub(super) struct World;
/// Format name, as it travels in the manifest and in the cache key.
pub(super) const NAME: &str = "world";
/// The file extension of a world.
const EXTENSION: &str = "t3dworld";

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
            .filter(|path| path.is_file() && is_world(path))
            .collect();
        Some(worlds).filter(|worlds| !worlds.is_empty())
    }
}

/// The refusal of `actor`'s, its message naming it first.
fn refused(code: &'static str, actor: &str, why: impl std::fmt::Display) -> CompilerError {
    CompilerError::new(code, format!("world actor \"{actor}\": {why}"))
}

/// Whether `path` names a world file, its extension in any case as the router reads it.
fn is_world(path: &Path) -> bool {
    path.extension()
        .is_some_and(|kind| kind.eq_ignore_ascii_case(EXTENSION))
}

/// Reads the world and writes its conversion into the cache. Nothing is written beside it.
fn convert(request: &SceneRequest<'_>, plugin: &dyn ScenePlugin) -> Result<PathBuf> {
    let started = Instant::now();
    // The router hands a world its world files alone, the source's or its folder's top's.
    let file = single_input(request.inputs, NAME, ".t3dworld world")?;
    let root = crate::compiler::source::safe_path::parent_or_dot(file).to_path_buf();
    let bytes = fs::read(file)?;
    let actors = read_world(&bytes, &root)?;
    let mut scene = SceneTables::new(plugin);
    scene.read_source(file, bytes.len(), &crate::hash(&bytes));
    let mut models: HashMap<PathBuf, Model> = HashMap::new();
    for actor in &actors {
        cancel::check(request.cancelled)?;
        if !models.contains_key(&actor.model) {
            let model = model(actor, request, &mut scene, &root)?;
            models.insert(actor.model.clone(), model);
        }
        place(actor, &models[&actor.model], &mut scene);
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

/// The model `actor` places, poured and walked once: refused, naming the actor, when no driver
/// reads it, its images lie outside the world's directory, its hierarchy does not compose, or it
/// holds what the world cannot place yet (`unsupported`). A cancelled job is refused as such.
fn model(
    actor: &Actor,
    request: &SceneRequest<'_>,
    scene: &mut SceneTables,
    root: &Path,
) -> Result<Model> {
    let poured = match pour(&actor.model, request, scene, root) {
        Ok(poured) => poured,
        Err(unpoured) => {
            cancel::check(request.cancelled)?;
            return Err(unpoured_refusal(actor, unpoured));
        }
    };
    if !poured.served {
        let why = "its model's images lie outside the world's directory (a model in an archive)";
        return Err(refused("IMPORT_ERROR", &actor.id, why));
    }
    let model = walk(actor, poured)?;
    count_left_out(&model, scene);
    Ok(model)
}

/// The refusal of a model the actor places that did not pour.
fn unpoured_refusal(actor: &Actor, unpoured: Unpoured) -> CompilerError {
    let model = actor.model.display();
    // What the model's driver or reading refuses keeps its code: the budget, a required extension.
    let (code, why) = match unpoured {
        Unpoured::NestedScene => (
            "IMPORT_ERROR",
            format!(
                "{model} places models itself (a world, a Unity scene), and a world places none"
            ),
        ),
        Unpoured::ImportFailed(code, note) => (code, note),
        Unpoured::Refused(error) => (error.code, error.message),
        other => (
            "IMPORT_ERROR",
            other
                .note()
                .unwrap_or_else(|| format!("{model} does not read back")),
        ),
    };
    refused(code, &actor.id, format!("its model is not read ({why})"))
}

/// Copies the model's nodes its scene reaches under a node named by the actor's id, each its own
/// transform, mesh and kept extensions, its `extras` holding the actor's id and settings over its
/// own. A driver's geometry is already in metres: no unit scale is added.
fn place(actor: &Actor, model: &Model, scene: &mut SceneTables) {
    let nodes = array(&model.poured.gltf, "nodes");
    let base = scene.nodes.len();
    let ranks: Vec<usize> = model.at.iter().map(|at| base + at).collect();
    for rank in &model.kept {
        let mut node = copy_node(&nodes[*rank], model, &ranks);
        let drawn = node.get("mesh").is_some() && model.still[*rank];
        node["extras"] = actor.extras(nodes[*rank].get("extras"), drawn);
        scene.node(node);
    }
    let roots: Vec<usize> = model.roots.iter().map(|root| ranks[*root]).collect();
    let mut node = actor.transform.clone();
    node.insert("name".into(), json!(actor.id));
    node.insert("children".into(), json!(roots));
    node.insert("extras".into(), actor.extras(None, false));
    scene.node(Value::Object(node));
}

/// A model node as the world places it: its name, transform, weights and kept extensions, its
/// mesh and children shifted to their scene ranks (`ranks`, by model rank).
fn copy_node(node: &Value, model: &Model, ranks: &[usize]) -> Value {
    let mut copy = serde_json::Map::new();
    for key in [
        "name",
        "matrix",
        "translation",
        "rotation",
        "scale",
        "weights",
        "mesh",
        "children",
    ] {
        if let Some(value) = node.get(key) {
            copy.insert(key.into(), value.clone());
        }
    }
    let kept: serde_json::Map<String, Value> =
        (node["extensions"].as_object().into_iter().flatten())
            .filter(|(name, _)| KEPT_EXTENSIONS.contains(&name.as_str()))
            .map(|(name, value)| (name.clone(), value.clone()))
            .collect();
    if !kept.is_empty() {
        copy.insert("extensions".into(), Value::Object(kept));
    }
    let mut copy = Value::Object(copy);
    let rules = [
        Rule::key("mesh", &model.poured.meshes),
        Rule::list("children", ranks),
    ];
    retarget(&mut copy, &rules);
    copy
}
