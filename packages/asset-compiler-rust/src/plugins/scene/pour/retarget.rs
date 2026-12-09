//! Shifting table references of a glTF document poured into another.
//!
//! A model yields a complete glTF, and its tables name each other by ranks that only make sense
//! in it. Pouring it into the scene is copying those tables after the scene's, so shifting
//! **all** those ranks — not only those we had in view. A forgotten reference does not become
//! empty: it names another model's row, and the scene then reads bytes that are not its own.
//! The shift rule lives here, and nowhere else.
use super::*;
use crate::support::json::as_usize;

/// Where a table rank is read in a subtree of the document.
enum Slot<'a> {
    /// Value of this exact key, at whatever depth it is found: that is what makes a primitive's
    /// material follow its mesh's, and a texture's extensions (`EXT_texture_webp`) its `source`.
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

/// Where to read a rank, the scene table it must point to, and whether a rank past the model's
/// table is dropped (`lenient`).
pub(crate) struct Rule<'a> {
    slot: Slot<'a>,
    map: &'a [usize],
    lenient: bool,
}

impl<'a> Rule<'a> {
    pub(crate) fn key(name: &'a str, map: &'a [usize]) -> Rule<'a> {
        Rule {
            slot: Slot::Key(name),
            map,
            lenient: false,
        }
    }
    pub(crate) fn suffix(name: &'a str, map: &'a [usize]) -> Rule<'a> {
        Rule {
            slot: Slot::Suffix(name),
            map,
            lenient: false,
        }
    }
    pub(crate) fn members(name: &'a str, map: &'a [usize]) -> Rule<'a> {
        Rule {
            slot: Slot::Members(name),
            map,
            lenient: false,
        }
    }
    pub(crate) fn list(name: &'a str, map: &'a [usize]) -> Rule<'a> {
        Rule {
            slot: Slot::List(name),
            map,
            lenient: false,
        }
    }
    /// The rule where a rank past the model's table, or a value that is no rank, is dropped as an
    /// unmapped one, never refused: a reference compiling the model alone reads as none — a
    /// texture's sampler (the default sampling) or image, a material's texture (left out, counted).
    pub(crate) fn lenient(self) -> Rule<'a> {
        Rule {
            lenient: true,
            ..self
        }
    }
}

/// Whether `test` holds for every item, each one visited: none is skipped once one fails, as
/// `all` would skip it, since each test rewrites its item.
fn every<T>(items: impl Iterator<Item = T>, mut test: impl FnMut(T) -> bool) -> bool {
    items.fold(true, |whole, item| test(item) & whole)
}

/// Shifts, in the whole subtree, every rank these rules name: `false` when one names a row its
/// model's table does not hold — a model naming what it lacks, which compiling it alone refuses —,
/// as a rank the map leaves out (`UNMAPPED`) or a lenient rule's (`Rule::lenient`) does not.
#[must_use]
pub(crate) fn retarget(value: &mut Value, rules: &[Rule<'_>]) -> bool {
    // No rule names anything: the subtree is not walked.
    if rules.is_empty() {
        return true;
    }
    match value {
        Value::Array(items) => every(items.iter_mut(), |item| retarget(item, rules)),
        Value::Object(fields) => {
            let applied = every(rules.iter(), |rule| apply(fields, rule));
            // An `extras` is its author's: its fields name no table, whatever their keys.
            let named = fields.iter_mut().filter(|(key, _)| *key != "extras");
            named.fold(applied, |whole, (_, item)| retarget(item, rules) && whole)
        }
        _ => true,
    }
}

/// Whether `item`, a rank, names a row of the table `map` shifts; a `null` names none, its key
/// removed, as compiling the model alone reads it (no material, no skin).
fn held(item: &Value, map: &[usize]) -> bool {
    item.is_null() || as_usize(item).is_some_and(|rank| rank < map.len())
}

/// A rule on the fields of this object: a key looked up, a suffix's keys alone named; `false` when
/// a rank names a row its model's table does not hold, but under a lenient rule.
fn apply(fields: &mut serde_json::Map<String, Value>, rule: &Rule<'_>) -> bool {
    shifted(fields, rule) || rule.lenient
}

/// `apply` whatever the rule's leniency: whether every rank it shifted names a row of its table.
fn shifted(fields: &mut serde_json::Map<String, Value>, rule: &Rule<'_>) -> bool {
    match rule.slot {
        Slot::Key(key) => shift(fields, key, rule.map),
        Slot::Suffix(suffix) => {
            let named = fields.iter_mut().filter(|(name, _)| name.ends_with(suffix));
            let infos = named.filter_map(|(_, info)| info.as_object_mut());
            every(infos, |info| shift(info, "index", rule.map))
        }
        Slot::Members(key) => fields
            .get_mut(key)
            .is_none_or(|item| members(item, rule.map)),
        // A rank the model's table does not carry names nothing in the scene: it leaves the list.
        Slot::List(key) => {
            let Some(Value::Array(items)) = fields.get_mut(key) else {
                return true;
            };
            let whole = items.iter().all(|item| held(item, rule.map));
            *items = (items.iter())
                .filter_map(|item| index(item, rule.map))
                .map(|rank| json!(rank))
                .collect();
            whole
        }
    }
}

/// Shifts the rank this key carries. A missing key does nothing; a rank the model's table does
/// not carry names nothing in the scene, and its key is removed rather than left pointing at a
/// neighbour's row.
fn shift(fields: &mut serde_json::Map<String, Value>, key: &str, map: &[usize]) -> bool {
    let Some(item) = fields.get_mut(key) else {
        return true;
    };
    let whole = held(item, map);
    match index(item, map) {
        Some(rank) => *item = json!(rank),
        None => {
            fields.remove(key);
        }
    }
    whole
}

/// Ranks an object whose field names belong to the document carries, or each object of an
/// array — an attribute set, a list of morph targets.
fn members(value: &mut Value, map: &[usize]) -> bool {
    match value {
        Value::Array(items) => every(items.iter_mut(), |item| members(item, map)),
        Value::Object(fields) => {
            let whole = fields.values().all(|value| held(value, map));
            fields.retain(|_, value| match index(value, map) {
                Some(rank) => {
                    *value = json!(rank);
                    true
                }
                None => false,
            });
            whole
        }
        _ => true,
    }
}

/// Shifts the rank at `pointer` in `value`, a table entry, by `map`: what a rule by key would
/// reach too widely (an `index` names many tables). A rank the map does not carry is removed;
/// `false` when it names a row its table does not hold.
#[must_use]
pub(super) fn shift_at(value: &mut Value, pointer: &str, map: &[usize]) -> bool {
    parent_fields(value, pointer).is_none_or(|(fields, key)| shift(fields, key, map))
}

/// The object that holds the field `pointer` names in `value`, with the field's key; `None` when
/// the pointer names no field of an object `value` holds.
pub(super) fn parent_fields<'v, 'p>(
    value: &'v mut Value,
    pointer: &'p str,
) -> Option<(&'v mut serde_json::Map<String, Value>, &'p str)> {
    let (parent, key) = pointer.rsplit_once('/')?;
    Some((value.pointer_mut(parent)?.as_object_mut()?, key))
}

/// Shifts each rank of the list at `pointer` in `value` by `map`, the list read by position: a
/// `null` stays one, and a rank the map does not carry becomes one; `false` when one names a row
/// its table does not hold.
#[must_use]
pub(super) fn shift_list_at(value: &mut Value, pointer: &str, map: &[usize]) -> bool {
    let Some(items) = value.pointer_mut(pointer).and_then(Value::as_array_mut) else {
        return true;
    };
    let mut whole = true;
    for item in items.iter_mut() {
        whole &= held(item, map);
        *item = index(item, map).map_or(Value::Null, |rank| json!(rank));
    }
    whole
}
