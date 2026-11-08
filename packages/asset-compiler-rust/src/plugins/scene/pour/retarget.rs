//! Shifting table references of a glTF document poured into another.
//!
//! A model yields a complete glTF, and its tables name each other by ranks that only make sense
//! in it. Pouring it into the scene is copying those tables after the scene's, so shifting
//! **all** those ranks — not only those we had in view. A forgotten reference does not become
//! empty: it names another model's row, and the scene then reads bytes that are not its own.
//! The shift rule lives here, and nowhere else.
use super::*;

/// Where a table rank is read in a subtree of the document.
pub(crate) enum Slot<'a> {
    /// Value of this exact key, at whatever depth it is found: that is what makes both views of
    /// a sparse accessor follow its direct view.
    Key(&'a str),
    /// The `index` field of any key ending with this suffix: that is how a material names its
    /// textures, `baseColorTexture` as `normalTexture`.
    Suffix(&'a str),
    /// Every value of the object this key carries, or of each object of that array: attribute
    /// names — `POSITION`, `TEXCOORD_0` — belong to the document, not to the format.
    Members(&'a str),
    /// Every rank of the list this key carries: a node's children.
    List(&'a str),
}

/// Where to read a rank, and the scene table it must point to.
pub(crate) struct Rule<'a> {
    pub(crate) slot: Slot<'a>,
    pub(crate) map: &'a [usize],
}

impl<'a> Rule<'a> {
    pub(crate) fn key(name: &'a str, map: &'a [usize]) -> Rule<'a> {
        Rule {
            slot: Slot::Key(name),
            map,
        }
    }
    pub(crate) fn suffix(name: &'a str, map: &'a [usize]) -> Rule<'a> {
        Rule {
            slot: Slot::Suffix(name),
            map,
        }
    }
    pub(crate) fn members(name: &'a str, map: &'a [usize]) -> Rule<'a> {
        Rule {
            slot: Slot::Members(name),
            map,
        }
    }
    pub(crate) fn list(name: &'a str, map: &'a [usize]) -> Rule<'a> {
        Rule {
            slot: Slot::List(name),
            map,
        }
    }
}

/// Shifts, in the whole subtree, every rank these rules name.
pub(crate) fn retarget(value: &mut Value, rules: &[Rule<'_>]) {
    match value {
        Value::Array(items) => items.iter_mut().for_each(|item| retarget(item, rules)),
        Value::Object(fields) => {
            let names: Vec<String> = fields.keys().cloned().collect();
            for rule in rules {
                for name in &names {
                    apply(fields, name, rule);
                }
            }
            fields.values_mut().for_each(|item| retarget(item, rules));
        }
        _ => {}
    }
}

/// A rule on a field of this object.
fn apply(fields: &mut serde_json::Map<String, Value>, name: &str, rule: &Rule<'_>) {
    match rule.slot {
        Slot::Key(key) if key == name => shift(fields, name, rule.map),
        Slot::Suffix(suffix) if name.ends_with(suffix) => {
            if let Some(info) = fields.get_mut(name).and_then(Value::as_object_mut) {
                shift(info, "index", rule.map);
            }
        }
        Slot::Members(key) if key == name => {
            if let Some(item) = fields.get_mut(name) {
                members(item, rule.map);
            }
        }
        // A rank the model's table does not carry names nothing in the scene: it leaves the list.
        Slot::List(key) if key == name => {
            if let Some(Value::Array(items)) = fields.get_mut(name) {
                *items = items
                    .iter()
                    .filter_map(|item| index(item, rule.map))
                    .map(|rank| json!(rank))
                    .collect();
            }
        }
        _ => {}
    }
}

/// Shifts the rank this key carries. A missing key does nothing; a rank the model's table does
/// not carry names nothing in the scene, and its key is removed rather than left pointing at a
/// neighbour's row.
fn shift(fields: &mut serde_json::Map<String, Value>, key: &str, map: &[usize]) {
    let Some(item) = fields.get(key) else {
        return;
    };
    match index(item, map) {
        Some(rank) => {
            fields.insert(key.to_string(), json!(rank));
        }
        None => {
            fields.remove(key);
        }
    }
}

/// Ranks an object whose field names belong to the document carries, or each object of an
/// array — an attribute set, a list of morph targets.
fn members(value: &mut Value, map: &[usize]) {
    match value {
        Value::Array(items) => items.iter_mut().for_each(|item| members(item, map)),
        Value::Object(fields) => {
            for name in fields.keys().cloned().collect::<Vec<String>>() {
                shift(fields, &name, map);
            }
        }
        _ => {}
    }
}

/// Shifts the rank at `pointer` in `value`, a table entry, by `map`: what a rule by key would
/// reach too widely (an `index` names many tables). A rank the map does not carry is removed.
pub(crate) fn shift_at(value: &mut Value, pointer: &str, map: &[usize]) {
    let Some((parent, key)) = pointer.rsplit_once('/') else {
        return;
    };
    if let Some(fields) = value.pointer_mut(parent).and_then(Value::as_object_mut) {
        shift(fields, key, map);
    }
}

/// Shifts each rank of the list at `pointer` in `value` by `map`, the list read by position: a
/// `null` stays one, and a rank the map does not carry becomes one.
pub(crate) fn shift_list_at(value: &mut Value, pointer: &str, map: &[usize]) {
    if let Some(items) = value.pointer_mut(pointer).and_then(Value::as_array_mut) {
        for item in items.iter_mut().filter(|item| !item.is_null()) {
            *item = index(item, map).map_or(Value::Null, |rank| json!(rank));
        }
    }
}
