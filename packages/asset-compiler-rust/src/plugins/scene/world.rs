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
            .filter(|path| path.is_file() && is_world(path))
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

/// Whether `path` names a world file, its extension in any case as the router reads it.
fn is_world(path: &Path) -> bool {
    path.extension()
        .is_some_and(|kind| kind.eq_ignore_ascii_case(EXTENSION))
}

/// A model as actors place it: poured once, then the nodes its scene reaches, in its order, and
/// its roots.
struct Model {
    poured: Poured,
    kept: Vec<usize>,
    roots: Vec<usize>,
}

/// Reads the world and writes its conversion into the cache. Nothing is written beside it.
fn convert(request: &SceneRequest<'_>, plugin: &dyn ScenePlugin) -> Result<PathBuf> {
    let started = Instant::now();
    let worlds: Vec<_> = request
        .inputs
        .iter()
        .filter(|input| is_world(input))
        .collect();
    let file = *single_input(&worlds, NAME, ".t3dworld world")?;
    let root = crate::compiler::source::safe_path::parent_or_dot(file).to_path_buf();
    let bytes = fs::read(file)?;
    let actors = read_world(&bytes, &root)?;
    let mut scene = SceneTables::new(plugin);
    scene.read_source(file, bytes.len(), &hash_file(file)?);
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
/// holds what the world cannot place yet (`unsupported`).
fn model(
    actor: &Actor,
    request: &SceneRequest<'_>,
    scene: &mut SceneTables,
    root: &Path,
) -> Result<Model> {
    let poured = pour(&actor.model, request, scene, root, NAME)
        .map_err(|unpoured| unpoured_refusal(actor, unpoured))?;
    if !poured.served {
        let why = "its model's images lie outside the world's directory (a model in an archive)";
        return Err(refused("IMPORT_ERROR", &actor.id, why));
    }
    unsupported(actor, &poured.gltf)?;
    let invalid = |e: CompilerError| {
        let why = format!("its model's hierarchy does not compose ({})", e.message);
        refused("IMPORT_ERROR", &actor.id, why)
    };
    let nodes = array(&poured.gltf, "nodes");
    let roots =
        crate::compiler::source::nodes::scene_roots(&poured.gltf, nodes).map_err(invalid)?;
    let (reached, _) =
        crate::compiler::source::nodes::scene_nodes(&poured.gltf).map_err(invalid)?;
    Ok(Model {
        poured,
        kept: reached.into_iter().collect(),
        roots,
    })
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

/// The node extensions a placed node keeps as they are: they name no table of the model.
const KEPT_EXTENSIONS: [&str; 1] = ["KHR_node_visibility"];
/// The node extensions a placed node leaves out, counted: the cells never hold lights.
const LIGHTS: &str = "KHR_lights_punctual";

/// A model that skins, animates, or whose nodes carry an extension the world does not place yet
/// (instances, strands, bodies: they name tables of the model the pour does not shift) is
/// refused: its bones, clips, copies or strands would be lost, so it stays an object of its own.
fn unsupported(actor: &Actor, gltf: &Value) -> Result<()> {
    let extension = array(gltf, "nodes").iter().find_map(|node| {
        (node["extensions"].as_object().into_iter().flatten())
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

/// Copies the model's nodes its scene reaches under a node named by the actor's id, each its own
/// transform, mesh and kept extensions, its `extras` holding the actor's id and settings over its
/// own. A driver's geometry is already in metres: no unit scale is added.
fn place(actor: &Actor, model: &Model, scene: &mut SceneTables) {
    let nodes = array(&model.poured.gltf, "nodes");
    let base = scene.nodes.len();
    let mut ranks = vec![None; nodes.len()];
    for (at, rank) in model.kept.iter().enumerate() {
        ranks[*rank] = Some(base + at);
    }
    for rank in &model.kept {
        let node = &nodes[*rank];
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
        let mesh = index(&node["mesh"], &model.poured.meshes);
        if let Some(mesh) = mesh {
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
        let extensions = node["extensions"].as_object();
        if extensions.is_some_and(|e| e.contains_key(LIGHTS)) {
            scene.report.add("world-model-light");
        }
        let kept: serde_json::Map<String, Value> = (extensions.into_iter().flatten())
            .filter(|(name, _)| KEPT_EXTENSIONS.contains(&name.as_str()))
            .map(|(name, value)| (name.clone(), value.clone()))
            .collect();
        if !kept.is_empty() {
            copy.insert("extensions".into(), Value::Object(kept));
        }
        copy.insert(
            "extras".into(),
            actor.extras(node.get("extras"), mesh.is_some()),
        );
        scene.node(Value::Object(copy));
    }
    let mut roots: Vec<usize> = Vec::new();
    for root in model.roots.iter().filter_map(|root| ranks[*root]) {
        if !roots.contains(&root) {
            roots.push(root);
        }
    }
    let mut node = actor.transform.clone();
    node.insert("name".into(), json!(actor.id));
    node.insert("children".into(), json!(roots));
    node.insert("extras".into(), actor.extras(None, false));
    scene.node(Value::Object(node));
}
