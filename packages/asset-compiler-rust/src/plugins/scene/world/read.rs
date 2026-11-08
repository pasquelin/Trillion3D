//! Reading a world file: its actors, each checked, a refusal naming the actor that does not read.
use super::*;
use crate::compiler::source::safe_path::safe_relative;
use serde_json::Map;
use std::collections::HashSet;

/// The fields a world file holds.
const WORLD_FIELDS: [&str; 2] = ["format", "actors"];
/// The `format` a world file names.
pub(crate) const WORLD_FORMAT: &str = "trillion3d-world-1";
/// The fields an actor holds.
const ACTOR_FIELDS: [&str; 7] = [
    "id",
    "source",
    "matrix",
    "translation",
    "rotation",
    "scale",
    "settings",
];

/// An actor of the world: its id, the model it places, its transform as a glTF node holds it,
/// and its object settings.
pub(super) struct Actor {
    pub(super) id: String,
    pub(super) model: PathBuf,
    pub(super) transform: Map<String, Value>,
    settings: Map<String, Value>,
}

impl Actor {
    /// The `extras` of a node the actor pours: `own`'s, then the actor's settings and id over them.
    pub(super) fn extras(&self, own: Option<&Value>) -> Value {
        let mut extras = own.and_then(Value::as_object).cloned().unwrap_or_default();
        extras.extend(self.settings.clone());
        extras.insert(ACTOR_EXTRA.into(), json!(self.id));
        Value::Object(extras)
    }
}

/// The world's refusal of its own file.
fn invalid(why: impl std::fmt::Display) -> CompilerError {
    CompilerError::new("INVALID_WORLD", format!("world: {why}"))
}

/// The actors of world file `bytes`, its models' paths under `root`.
pub(super) fn read_world(bytes: &[u8], root: &Path) -> Result<Vec<Actor>> {
    let world: Value = serde_json::from_slice(bytes).map_err(invalid)?;
    let map = world
        .as_object()
        .ok_or_else(|| invalid("a world is a JSON object"))?;
    unknown(map, &WORLD_FIELDS)
        .map_err(|key| invalid(format!("{key} is not a field of a world")))?;
    if map.get("format").and_then(Value::as_str) != Some(WORLD_FORMAT) {
        return Err(invalid(format!("format must be \"{WORLD_FORMAT}\"")));
    }
    let listed = map.get("actors").and_then(Value::as_array);
    let listed = listed.ok_or_else(|| invalid("actors must be a list"))?;
    let mut ids = HashSet::new();
    let mut actors = Vec::with_capacity(listed.len());
    for (at, value) in listed.iter().enumerate() {
        let actor = read_actor(value, at, root)?;
        if !ids.insert(actor.id.clone()) {
            return Err(refused(
                "INVALID_WORLD",
                &actor.id,
                "this id is given to two actors",
            ));
        }
        actors.push(actor);
    }
    Ok(actors)
}

/// The first key of `map` that `known` does not hold.
fn unknown<'m>(map: &'m Map<String, Value>, known: &[&str]) -> std::result::Result<(), &'m str> {
    match map.keys().find(|key| !known.contains(&key.as_str())) {
        Some(key) => Err(key),
        None => Ok(()),
    }
}

/// Actor `at` of the list.
fn read_actor(value: &Value, at: usize, root: &Path) -> Result<Actor> {
    let map = value
        .as_object()
        .ok_or_else(|| invalid(format!("actors[{at}] is not an object")))?;
    let id = match map.get("id").and_then(Value::as_str) {
        Some(id) if !id.is_empty() => id.to_string(),
        _ => {
            return Err(invalid(format!(
                "actors[{at}].id must be a text, not empty"
            )))
        }
    };
    let bad = |why: String| refused("INVALID_WORLD", &id, why);
    unknown(map, &ACTOR_FIELDS).map_err(|key| bad(format!("{key} is not a field of an actor")))?;
    let source = map
        .get("source")
        .and_then(Value::as_str)
        .unwrap_or_default();
    let relative = safe_relative(source, &['/']).ok_or_else(|| {
        bad(format!(
            "source {source:?} must be a path under the world's directory"
        ))
    })?;
    let model = root.join(&relative);
    if !model.is_file() {
        return Err(bad(format!("source {relative} names no file")));
    }
    let transform = transform(map).map_err(bad)?;
    let settings = match map.get("settings") {
        None | Some(Value::Null) => Map::new(),
        Some(Value::Object(settings)) => settings.clone(),
        Some(_) => return Err(bad("settings must be an object".into())),
    };
    let names: Vec<&str> = [crate::HLOD_MARK]
        .into_iter()
        .chain(crate::OBJECT_SETTINGS)
        .collect();
    unknown(&settings, &names).map_err(|key| {
        bad(format!(
            "settings.{key} is not a setting ({})",
            names.join(", ")
        ))
    })?;
    Ok(Actor {
        id,
        model,
        transform,
        settings,
    })
}

/// The actor's transform as a glTF node holds it: a matrix of 16 numbers, or a translation, a
/// rotation (a quaternion x, y, z, w) and a scale, each finite.
fn transform(map: &Map<String, Value>) -> std::result::Result<Map<String, Value>, String> {
    let mut out = Map::new();
    let trs = ["translation", "rotation", "scale"];
    if map.contains_key("matrix") && trs.iter().any(|key| map.contains_key(*key)) {
        return Err(
            "a matrix and a translation, rotation or scale cannot be given together".into(),
        );
    }
    for (key, length) in [
        ("matrix", 16),
        ("translation", 3),
        ("rotation", 4),
        ("scale", 3),
    ] {
        let Some(value) = map.get(key) else {
            continue;
        };
        let numbers: Option<Vec<f64>> = value
            .as_array()
            .filter(|items| items.len() == length)
            .and_then(|items| items.iter().map(Value::as_f64).collect());
        match numbers.filter(|numbers| numbers.iter().all(|n| n.is_finite())) {
            Some(numbers) => out.insert(key.into(), json!(numbers)),
            None => return Err(format!("{key} must be {length} finite numbers")),
        };
    }
    Ok(out)
}
