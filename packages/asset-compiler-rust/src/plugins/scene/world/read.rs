//! Reading a world file: its actors, each checked, a refusal naming the actor that does not read.
use super::*;
use crate::compiler::args::objects::ObjectSettings;
use crate::compiler::source::safe_path::safe_relative;
use crate::compiler::validate::Fields;
use serde_json::Map;
use std::collections::HashSet;

/// The readers of a world file.
const WORLD: Fields = Fields("INVALID_WORLD");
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
/// the `extras` every node it pours carries (its id and object settings), and its HLOD layer.
pub(super) struct Actor {
    pub(super) id: String,
    pub(super) model: PathBuf,
    pub(super) transform: Map<String, Value>,
    extras: Map<String, Value>,
    layer: Option<Value>,
}

impl Actor {
    /// The `extras` of a node the actor pours: `own`'s, then the actor's id and settings over
    /// them, and its HLOD layer on a node that draws (`drawn`): a mark on a group would be told
    /// unplaced.
    pub(super) fn extras(&self, own: Option<&Value>, drawn: bool) -> Value {
        let mut extras = match own.and_then(Value::as_object) {
            Some(own) => {
                let mut extras = own.clone();
                extras.extend(self.extras.clone());
                extras
            }
            None => self.extras.clone(),
        };
        if let Some(layer) = self.layer.as_ref().filter(|_| drawn) {
            extras.insert(crate::HLOD_MARK.into(), layer.clone());
        }
        Value::Object(extras)
    }
}

/// The actors of world file `bytes`, its models' paths under `root`.
pub(super) fn read_world(bytes: &[u8], root: &Path) -> Result<Vec<Actor>> {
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
    let mut ids = HashSet::new();
    let mut actors = Vec::new();
    for (at, value) in listed.map_err(invalid)?.iter().enumerate() {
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

/// Actor `at` of the list.
fn read_actor(value: &Value, at: usize, root: &Path) -> Result<Actor> {
    let what = format!("actors[{at}]");
    let id = (value
        .get("id")
        .map(|id| WORLD.text(Some(id), &format!("{what}.id"))))
    .unwrap_or_else(|| Err(WORLD.bad(format!("{what}.id is not a string"))))
    .ok()
    .filter(|id| !id.is_empty())
    .ok_or_else(|| WORLD.bad(format!("world: {what}.id must be a text, not empty")))?
    .to_string();
    let bad = |why: String| refused("INVALID_WORLD", &id, why);
    let map = WORLD
        .known(value, &ACTOR_FIELDS, "the actor")
        .map_err(|e| bad(e.message))?;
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
    let transform = transform(map).map_err(|e| bad(e.message))?;
    let mut settings = match map.get("settings") {
        None | Some(Value::Null) => Map::new(),
        Some(settings) => WORLD
            .object(settings, "settings")
            .map_err(|e| bad(e.message))?
            .clone(),
    };
    let layer = settings.remove(crate::HLOD_MARK);
    if let Some(layer) = &layer {
        WORLD
            .text(Some(layer), "settings.hlod")
            .map_err(|e| bad(e.message))?;
    }
    // The settings read as `objectSettings` reads its own: a key or a value it refuses is the
    // actor's refusal, here, rather than a node's at the compile.
    ObjectSettings::read(Some(&Value::Object(settings.clone()))).map_err(bad)?;
    let mut extras = settings;
    extras.insert(ACTOR_EXTRA.into(), json!(id));
    Ok(Actor {
        id,
        model,
        transform,
        extras,
        layer,
    })
}

/// The actor's transform as a glTF node holds it: a matrix of 16 numbers, or a translation, a
/// rotation (a quaternion x, y, z, w) and a scale, each finite.
fn transform(map: &Map<String, Value>) -> Result<Map<String, Value>> {
    let trs = ["translation", "rotation", "scale"];
    if map.contains_key("matrix") && trs.iter().any(|key| map.contains_key(*key)) {
        return Err(
            WORLD.bad("a matrix and a translation, rotation or scale cannot be given together")
        );
    }
    let mut out = Map::new();
    if let Some(matrix) = map.get("matrix") {
        out.insert(
            "matrix".into(),
            json!(WORLD.numbers::<16>(Some(matrix), "matrix")?),
        );
    }
    if let Some(value) = map.get("translation") {
        out.insert(
            "translation".into(),
            json!(WORLD.numbers::<3>(Some(value), "translation")?),
        );
    }
    if let Some(value) = map.get("rotation") {
        out.insert(
            "rotation".into(),
            json!(WORLD.numbers::<4>(Some(value), "rotation")?),
        );
    }
    if let Some(value) = map.get("scale") {
        out.insert(
            "scale".into(),
            json!(WORLD.numbers::<3>(Some(value), "scale")?),
        );
    }
    Ok(out)
}
