//! World driver: a scene of placed models, each an actor, becomes one glTF intermediate scene,
//! which the compiler cuts into cells and builds the HLOD of as it does any model's.
//!
//! A world file (`.t3dworld`, JSON) lists actors: an id, the model file it places, relative to the
//! world's directory, its transform, and its object settings under the engine's names (the HLOD
//! layer under `hlod`, then `hlodInclude`, `spatiallyLoaded`… as `objectSettings` names them). Each
//! model is read by its own driver once, whatever the number of actors placing it (`pour`), then
//! its whole hierarchy is copied under a node named by the actor's id. Every node an actor pours
//! carries the actor's id in its `extras` (`ACTOR_EXTRA`) and its settings, so an option's rule
//! names an actor by `{"extras": {"actor": id}}`, and a node of a placed model by that and its
//! name: two models that each hold a `Chair` never mix.
//!
//! A model's skins, clips, morphs, instances, strands and lights come with it, once per actor,
//! naming the actor's own nodes and the model's own accessors and lights (`place`), its images,
//! its lights' profiles and its nodes' volumes named from its folder; a skin no node its scene
//! reaches bends by is left out, a clip's channel moving a node it does not reach names none.
//!
//! It loads every actor it can, at best, telling what it leaves out under a code naming the actor
//! in a note. An actor is left out (`LEFT_OUT`) when its entry does not read — an id empty, a
//! model path that leaves the world's directory or names no file, a transform that is not one — or
//! its model does not: no driver reads it, its driver or its reading refuses it, it names a row it
//! does not hold, its hierarchy does not compose, it places models itself. An actor is placed
//! without what does not read: a field or setting the engine does not read, a clip choice naming
//! no animation (`SETTING_DROPPED`); what the world does not place yet — bodies, pointer channels,
//! a skin bending by a node the scene does not reach, motion above a root (`CONTENT_DROPPED`,
//! `walk::dropped`); the files an archived model names, outside the served directory
//! (`FILES_UNSERVED`); its cameras, the world drawing through its own. The job stops only for a
//! world file that does not read, an id given to two actors, the job's budget, a cancellation.
use super::*;
use crate::plugins::scene::convert::SceneTables;
use crate::plugins::scene::pour::{
    index, lacks, merge_entries, merged, pour, retarget, Poured, Rule, Unpoured, UNMAPPED,
};
use crate::CompilerError;
use std::collections::{hash_map::Entry, HashMap};
use std::{fs, time::Instant};

mod clip;
mod place;
mod read;
mod walk;

use crate::compiler::validate::values;
use crate::support::json::picked;
use place::place;
use read::{read_world, Actor};
use walk::{walk, Model};

pub(super) static WORLD: World = World;
pub(super) struct World;
/// Format name, as it travels in the manifest and in the cache key.
pub(super) const NAME: &str = "world";
/// The file extension of a world.
const EXTENSION: &str = "t3dworld";
/// An actor left out: its entry or its model does not read.
const LEFT_OUT: &str = "world-actor-left-out";
/// A field or setting an actor gives, or a node of its model, that is not followed: its layer the
/// job does not name among them, told when the job opens (`Hlod::dropped_layers`).
pub(crate) const SETTING_DROPPED: &str = "world-actor-setting-dropped";
/// What of an actor's model the world does not place yet (`walk::dropped`).
const CONTENT_DROPPED: &str = "world-actor-content-dropped";
/// The files an actor's model names that the scene does not serve.
const FILES_UNSERVED: &str = "world-actor-files-unserved";

impl Plugin for World {
    fn name(&self) -> &'static str {
        NAME
    }
    fn version(&self) -> &'static str {
        "world-2"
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
    fn places_models(&self) -> bool {
        true
    }
    fn project_precedence(&self) -> u8 {
        1
    }
    /// A directory whose top holds a world is the world's: its world files are the job's entries,
    /// the models under it read through them, never competing sources.
    fn project_inputs(&self, directory: &Path) -> Option<Vec<PathBuf>> {
        // A world file is named as the router names a source: one it would skip claims nothing.
        let safe = |path: &PathBuf| {
            (path.file_name().and_then(|name| name.to_str()))
                .is_some_and(crate::is_safe_source_name)
        };
        let worlds = (fs::read_dir(directory).ok()?.flatten())
            .map(|entry| entry.path())
            .filter(|path| safe(path) && is_world(path) && path.is_file());
        Some(worlds.collect())
    }
}

/// The refusal of `actor`'s, its message naming it first.
fn refused(code: &'static str, actor: &str, why: impl std::fmt::Display) -> CompilerError {
    actors(actor, CompilerError::new(code, why.to_string()))
}

/// `refusal` as `actor`'s, its message naming it first (`prefixed`), its code and scope kept.
fn actors(actor: &str, refusal: CompilerError) -> CompilerError {
    refusal.prefixed(format_args!("world actor \"{actor}\""))
}

/// Whether `path` names a world file, its extension read as the router reads it.
fn is_world(path: &Path) -> bool {
    let name = path.file_name().and_then(|name| name.to_str());
    name.and_then(crate::plugins::extension_of).as_deref() == Some(EXTENSION)
}

/// Reads the world and writes its conversion into the cache. Nothing is written beside it.
fn convert(request: &SceneRequest<'_>, plugin: &dyn ScenePlugin) -> Result<PathBuf> {
    let started = Instant::now();
    // The router hands a world its world files alone, the source's or its folder's top's.
    let file = single_input(request.inputs, NAME, ".t3dworld world")?;
    let root = crate::compiler::source::safe_path::parent_or_dot(file).to_path_buf();
    let bytes = fs::read(file)?;
    let (actors, real, told) = read_world(&bytes, &root)?;
    let mut scene = SceneTables::new(plugin);
    scene.read_source(file, bytes.len(), &crate::hash(&bytes));
    for (code, why) in told {
        scene.report.add(code);
        scene.report.notes.push(why);
    }
    // A model that does not read leaves out every actor placing it, told for each.
    let mut models: HashMap<&Path, std::result::Result<Model, String>> = HashMap::new();
    let mut placed = 0;
    for actor in &actors {
        cancel::check(request.cancelled)?;
        // What a model poured before its hierarchy or its first placing failed is taken back: its
        // bytes, rows and lights stay neither in the world nor in the next models' budget.
        let before = (scene.mark(), scene.lights.len());
        let (model, first) = match models.entry(actor.key.as_path()) {
            Entry::Occupied(known) => (known.into_mut(), false),
            Entry::Vacant(at) => (at.insert(model(actor, request, &mut scene, &real)?), true),
        };
        let done = match model {
            Ok(read) => place(actor, read, &mut scene),
            Err(why) => Err(why.clone()),
        };
        match done {
            Ok(()) => placed += 1,
            Err(why) => {
                if first {
                    scene.roll_back(before.0);
                    scene.lights.truncate(before.1);
                }
                scene.report.add(LEFT_OUT);
                let note = format!(
                    "world actor \"{}\": its model is not read ({why})",
                    actor.id
                );
                scene.report.notes.push(note);
                *model = Err(why);
            }
        }
    }
    scene.count("actors", placed);
    // What the models held of their own is the scene's now: freed before the scene is written.
    drop(models);
    super::finish(
        scene,
        request,
        plugin,
        file,
        started,
        "world: no actor of this world draws a mesh",
    )
}

/// The model `actor` places, poured and walked once, what of it the world does not place yet told
/// once for the model, naming the actor (`walk::dropped`, `Poured::unserved`); why it does not
/// read when no driver reads it, its driver or its reading refuses it, or its hierarchy does not
/// compose (`walk`). The job's budget and a cancellation stop the job.
fn model(
    actor: &Actor,
    request: &SceneRequest<'_>,
    scene: &mut SceneTables,
    root: &Path,
) -> Result<std::result::Result<Model, String>> {
    // Read where it really lies, its files beside it, whatever the spelling or link naming it.
    let poured = match pour(&actor.key, request, scene, root) {
        Ok(poured) => poured,
        // The job's own refusal, told as the actor's (`actors`), its scope kept: the job stops.
        Err(Unpoured::Refused(mut refusal)) => {
            refusal.message = format!("its model is not read ({})", refusal.message);
            return Err(actors(&actor.id, refusal));
        }
        Err(unpoured) => {
            cancel::check(request.cancelled)?;
            return Ok(Err(unread(unpoured)));
        }
    };
    let model = walk(poured, &mut scene.lights);
    if let Ok(model) = &model {
        let whose = format!(
            "world actor \"{}\" (and every actor placing its model)",
            actor.id
        );
        let files = (model.poured.unserved > 0).then(|| {
            let count = model.poured.unserved;
            format!("{count} files its model names lie outside the served directory: left out")
        });
        for why in model.dropped.iter().cloned().chain(files) {
            scene.report.notes.push(format!("{whose}: {why}"));
        }
    }
    Ok(model)
}

/// Why a model the actor places did not pour, as the note telling the actor left out says it.
fn unread(unpoured: Unpoured) -> String {
    match unpoured {
        Unpoured::NestedScene(refusal) | Unpoured::Refused(refusal) => refusal.message,
        Unpoured::ImportFailed(note)
        | Unpoured::FormatUnknown(note)
        | Unpoured::BufferUnreadable(note) => note,
    }
}
