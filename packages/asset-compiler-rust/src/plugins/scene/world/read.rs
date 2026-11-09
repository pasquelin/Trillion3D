//! Reading a world file: its actors, each checked; one that does not read is left out, a setting
//! that does not read left out of its actor, each told naming the actor.
use super::*;
use crate::compiler::source::node_transform::TRANSFORM_KEYS;
use crate::compiler::source::safe_path::safe_relative;
use crate::compiler::validate::Fields;
use crate::{ACTOR_EXTRA, ACTOR_LAYER_EXTRA};
use serde_json::Map;
use std::collections::{HashMap, HashSet};

/// The `extras` an actor's settings give its nodes.
type Settings = Map<String, Value>;

/// The readers of a world file.
const WORLD: Fields = Fields("INVALID_WORLD");
/// The fields a world file holds.
const WORLD_FIELDS: [&str; 2] = ["format", "actors"];
/// The `format` a world file names.
const WORLD_FORMAT: &str = "trillion3d-world-1";
/// The fields an actor holds beside its transform's (`TRANSFORM_KEYS`).
const ACTOR_FIELDS: [&str; 3] = ["id", "source", "settings"];

/// An actor of the world: its id, the model it places, its transform as a glTF node holds it,
/// and the `extras` every node it pours carries: its id, its object settings and its HLOD layer
/// (`ACTOR_LAYER_EXTRA`).
pub(super) struct Actor {
    pub(super) id: String,
    /// The model's file where it really lies, read there: one file reached by two spellings or a
    /// link is one model, read once.
    pub(super) key: PathBuf,
    pub(super) transform: Value,
    extras: Map<String, Value>,
}

impl Actor {
    /// Whether the actor's settings set `key`, replacing a node's own.
    pub(super) fn sets(&self, key: &str) -> bool {
        self.extras.contains_key(key)
    }

    /// The `extras` of a node the actor pours: `own`'s, then the actor's over them; its layer
    /// replaces the node's own mark, and an actor's layer the model carries from another world is
    /// never this actor's.
    pub(super) fn extras(&self, own: Option<&Value>) -> Map<String, Value> {
        let mut extras = own.and_then(Value::as_object).cloned().unwrap_or_default();
        extras.remove(ACTOR_LAYER_EXTRA);
        if self.extras.contains_key(ACTOR_LAYER_EXTRA) {
            extras.remove(crate::HLOD_MARK);
        }
        extras.extend(self.extras.iter().map(|(k, v)| (k.clone(), v.clone())));
        extras
    }
}

/// What reading a world tells of its actors: a report code, and why, naming the actor.
pub(super) type Told = (&'static str, String);

/// The actors of world file `bytes`, its models' paths under `root`, and what of them it leaves
/// out (`Told`): an actor that does not read, a field or a setting it gives that does not. Refused
/// when the file is no world, or gives one id to two actors.
pub(super) fn read_world(bytes: &[u8], root: &Path) -> Result<(Vec<Actor>, PathBuf, Vec<Told>)> {
    let invalid = |e: CompilerError| WORLD.bad(format!("world: {}", e.message));
    let world: Value =
        serde_json::from_slice(bytes).map_err(|e| WORLD.bad(format!("world: {e}")))?;
    let map = WORLD
        .known(&world, &WORLD_FIELDS, "the world")
        .map_err(invalid)?;
    if map.get("format").and_then(Value::as_str) != Some(WORLD_FORMAT) {
        return Err(WORLD.bad(format!("world: format must be \"{WORLD_FORMAT}\"")));
    }
    let listed = WORLD.array(map.get("actors").unwrap_or(&Value::Null), "actors");
    let real = crate::support::system::canonical(root)
        .map_err(|e| WORLD.bad(format!("world: its directory does not resolve ({e})")))?;
    let mut ids: HashSet<&str> = HashSet::new();
    let mut reading = Reading {
        root,
        real,
        fields: ACTOR_FIELDS.into_iter().chain(TRANSFORM_KEYS).collect(),
        names: [crate::HLOD_MARK]
            .into_iter()
            .chain(crate::OBJECT_SETTINGS)
            .collect(),
        found: HashMap::new(),
    };
    let (mut actors, mut told) = (Vec::new(), Vec::new());
    for (at, value) in listed.map_err(invalid)?.iter().enumerate() {
        // An id given twice is told first, whatever else its second actor gets wrong; an empty id
        // is none, its actor left out as one without (`read_actor`).
        let id = value.get("id").and_then(Value::as_str);
        if let Some(id) = id.filter(|id| !id.is_empty() && !ids.insert(id)) {
            let why = "this id is given to two actors";
            return Err(refused("INVALID_WORLD", id, why));
        }
        match read_actor(value, at, &mut reading, &mut told) {
            Ok(actor) => actors.push(actor),
            Err(why) => told.push((LEFT_OUT, why)),
        }
    }
    Ok((actors, reading.real, told))
}

/// What reading every actor shares: the world's folder, as given and where it really lies, the
/// fields an actor holds, the settings it may name, and the models already found, each looked for
/// once.
struct Reading<'a> {
    root: &'a Path,
    real: PathBuf,
    fields: Vec<&'static str>,
    names: Vec<&'static str>,
    found: HashMap<PathBuf, PathBuf>,
}

/// Actor `at` of the list, a field or a setting of it that does not read left out, told (`told`);
/// why, naming it, when the actor itself does not read: an id that is no text or is empty, a
/// source outside the world's folder or naming no file, a transform that is not one.
fn read_actor(
    value: &Value,
    at: usize,
    reading: &mut Reading<'_>,
    told: &mut Vec<Told>,
) -> std::result::Result<Actor, String> {
    let id = (value.get("id").and_then(Value::as_str))
        .filter(|id| !id.is_empty())
        .ok_or_else(|| format!("world: actors[{at}].id must be a text, not empty"))?
        .to_string();
    let named = |why: String| format!("world actor \"{id}\": {why}");
    let map = value
        .as_object()
        .ok_or_else(|| named("it is no object".into()))?;
    for key in (map.keys()).filter(|key| !reading.fields.iter().any(|field| field == key)) {
        let why = format!("its field {key} is none an actor has: ignored");
        told.push((SETTING_DROPPED, named(why)));
    }
    let source = (map.get("source").and_then(Value::as_str))
        .ok_or_else(|| named("its source must be a text".into()))?;
    let key = reading.model(source).map_err(named)?;
    let transform = transform(map).map_err(|e| named(e.message))?;
    let mut tell = |why: String| told.push((SETTING_DROPPED, named(why)));
    let mut extras = reading.settings(map.get("settings"), &mut tell);
    extras.insert(ACTOR_EXTRA.into(), json!(id));
    Ok(Actor {
        id,
        key,
        transform,
        extras,
    })
}

impl Reading<'_> {
    /// Where the model file `source` names under the world's folder really lies: looked for once
    /// whatever the actors naming it, a link followed only to a file the folder holds.
    fn model(&mut self, source: &str) -> std::result::Result<PathBuf, String> {
        let relative = safe_relative(source, &['/']).ok_or_else(|| {
            format!("source {source:?} must be a path under the world's directory")
        })?;
        let model = self.root.join(&relative);
        if let Some(key) = self.found.get(&model) {
            return Ok(key.clone());
        }
        if !model.is_file() {
            return Err(format!("source {relative} names no file"));
        }
        let real = crate::support::system::canonical(&model)
            .map_err(|e| format!("source {relative} does not resolve ({e})"))?;
        if !real.starts_with(&self.real) {
            return Err(format!(
                "source {relative} leads outside the world's directory"
            ));
        }
        self.found.insert(model, real.clone());
        Ok(real)
    }

    /// The `extras` an actor's `settings` give its nodes: its object settings, each value read as
    /// a node's own, and its HLOD layer (`ACTOR_LAYER_EXTRA`); a null setting is none, as a node's
    /// own is, never hiding the model node's own value. One that does not read is left out, why
    /// told (`tell`): the compile reads the rest as a node's own.
    fn settings(&self, settings: Option<&Value>, tell: &mut dyn FnMut(String)) -> Settings {
        let mut settings = match settings {
            None | Some(Value::Null) => Map::new(),
            Some(Value::Object(settings)) => settings.clone(),
            Some(_) => {
                tell("its settings are no object: ignored".into());
                Map::new()
            }
        };
        settings.retain(|key, value| {
            let known = self.names.iter().any(|name| name == key);
            if !known {
                tell(format!(
                    "its setting {key} is none the engine names: ignored"
                ));
            }
            known && !value.is_null()
        });
        let layer = settings.remove(crate::HLOD_MARK).filter(|layer| {
            let text = layer.is_string();
            if !text {
                tell(format!(
                    "its settings.{} is no text: ignored",
                    crate::HLOD_MARK
                ));
            }
            text
        });
        let check = crate::compiler::args::objects::ObjectSettings::check_own;
        let keys: Vec<String> = settings.keys().cloned().collect();
        for key in keys {
            if let Err(e) = check(&picked(Some(&settings), &[key.as_str()]), "settings.") {
                settings.remove(&key);
                tell(format!("{}: ignored", e.message));
            }
        }
        // Settings that each read may still not read together: none is then followed.
        if let Err(e) = check(&settings, "settings.") {
            settings.clear();
            tell(format!("{}: its settings are ignored", e.message));
        }
        if let Some(layer) = layer {
            settings.insert(ACTOR_LAYER_EXTRA.into(), layer);
        }
        settings
    }
}

/// The actor's transform as a glTF node holds it: a matrix, or a translation, a rotation (a
/// quaternion x, y, z, w) and a scale, read as a glTF node's (`local_matrix`), never both.
fn transform(map: &Map<String, Value>) -> Result<Value> {
    let [matrix, trs @ ..] = TRANSFORM_KEYS;
    if map.contains_key(matrix) && trs.iter().any(|key| map.contains_key(*key)) {
        return Err(
            WORLD.bad("a matrix and a translation, rotation or scale cannot be given together")
        );
    }
    let node = Value::Object(picked(Some(map), &TRANSFORM_KEYS));
    crate::compiler::source::node_transform::local_matrix(&node)
        .map_err(|e| WORLD.bad(e.message))?;
    Ok(node)
}
